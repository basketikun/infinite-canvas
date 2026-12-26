type Scalar = string | number | boolean;
export type Workflow = Record<string, {
    class_type: string;
    inputs: Record<string, unknown>;
    _meta?: { title?: string };
}>;

function record(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === "object" && !Array.isArray(value);
}

export function parseWorkflow(text: string): Workflow {
    const graph = JSON.parse(text);
    if (!record(graph) || !Object.keys(graph).length || Object.values(graph).some(node =>
        !record(node) || typeof node.class_type !== "string" || !node.class_type.trim() || !record(node.inputs)
    )) {
        throw new Error("请从 ComfyUI 导出 API 格式的工作流 JSON。");
    }
    return graph as Workflow;
}

export function fields(graph: Workflow) {
    return Object.entries(graph).flatMap(([nodeId, node]) =>
        Object.entries(node.inputs).flatMap(([key, value]) => {
            if (typeof value !== "string" && typeof value !== "boolean" && typeof value !== "number") return [];
            const title = node._meta?.title || node.class_type;
            return [{ id: JSON.stringify([nodeId, key]), label: `#${nodeId} ${title} · ${key}`, value }];
        })
    );
}

function convert(text: string, value: Scalar, label: string): Scalar {
    if (typeof value === "string") return text;
    const input = text.trim();
    if (typeof value === "boolean") {
        if (input === "true" || input === "false") return input === "true";
        throw new Error(`${label} 需要 true 或 false`);
    }
    const number = Number(input);
    if (!input || !Number.isFinite(number)) throw new Error(`${label} 需要有效数字`);
    return number;
}

export function bind(graph: Workflow, values: Record<string, string>) {
    const prompt = structuredClone(graph);
    for (const { id, value, label } of fields(graph)) {
        if (!Object.hasOwn(values, id)) continue;
        const [nodeId, key] = JSON.parse(id);
        prompt[nodeId].inputs[key] = convert(values[id], value, label);
    }
    return prompt;
}

async function request(path: string, signal: AbortSignal, body?: string) {
    signal.throwIfAborted();
    const response = await fetch("http://127.0.0.1:8188" + path, {
        signal,
        redirect: "error",
        credentials: "omit",
        ...(body && { method: "POST", headers: { "Content-Type": "application/json" }, body }),
    });
    if (!response.ok) {
        const data = await response.json().catch(() => null);
        throw new Error(data?.error?.message || `ComfyUI 请求失败（HTTP ${response.status}）`);
    }
    return response;
}

async function images(outputs: Record<string, { images?: { filename: string; subfolder: string; type: string }[] }>, signal: AbortSignal) {
    const result: Blob[] = [];
    for (const output of Object.values(outputs)) {
        for (const { filename, subfolder, type } of output.images ?? []) {
            if (type !== "output") continue;
            const query = new URLSearchParams({ filename, subfolder: subfolder || "", type });
            const blob = await (await request("/view?" + query, signal)).blob();
            if (!blob.type.startsWith("image/")) throw new Error("ComfyUI 返回的文件不是图片。");
            result.push(blob);
        }
    }
    if (!result.length) throw new Error("没有找到输出图片，请在工作流中添加 SaveImage 节点。");
    return result;
}

function waitForUpdate(signal: AbortSignal) {
    signal.throwIfAborted();
    return new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
            signal.removeEventListener("abort", cancel);
            resolve();
        }, 5000);
        function cancel() {
            clearTimeout(timer);
            reject(signal.reason);
        }
        signal.addEventListener("abort", cancel, { once: true });
    });
}

export async function runWorkflow(graph: Workflow, values: Record<string, string>, signal: AbortSignal): Promise<Blob[]> {
    const body = JSON.stringify({ prompt: bind(graph, values) });
    const { prompt_id: id } = await (await request("/prompt", signal, body)).json();
    if (typeof id !== "string" || !/^[\w-]+$/.test(id)) throw new Error("ComfyUI 未返回有效的任务编号。");
    for (;;) {
        await waitForUpdate(signal);
        const history = await (await request("/history/" + id, signal)).json();
        const job = history[id];
        if (job) {
            if (job.status?.status_str === "error" || job.status?.completed === false) {
                const error = job.status.messages?.find(([type]: string[]) => type === "execution_error");
                throw new Error(error?.[1]?.exception_message || "ComfyUI 执行失败或已中止。");
            }
            return images(job.outputs ?? {}, signal);
        }
    }
}
