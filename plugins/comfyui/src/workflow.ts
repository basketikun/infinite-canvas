type Scalar = string | number | boolean;
export type Workflow = Record<string, {
    class_type: string;
    inputs: Record<string, unknown>;
    _meta?: { title?: string };
}>;
export type WorkflowField = { id: string; label: string; value: Scalar };
export type TextMap = Record<string, string>;
export type ValueNode = { id: string; type: string; metadata?: { content?: unknown } | undefined };

export const COMFY_ORIGIN = "http://127.0.0.1:8188";

export class ComfyConnectionError extends Error {
    constructor(cause?: unknown) {
        super("无法连接本机 ComfyUI（127.0.0.1:8188）", { cause });
        this.name = "ComfyConnectionError";
    }
}

function record(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === "object" && !Array.isArray(value);
}

export function parseErrorText(cause: unknown) {
    if (cause instanceof SyntaxError) return "JSON 格式有误，请从 ComfyUI 导出 API 格式的工作流。";
    return cause instanceof Error && cause.message ? cause.message : "请从 ComfyUI 导出 API 格式的工作流 JSON。";
}

export function connectionErrorText(origin?: string) {
    const source = (origin ?? (typeof location !== "undefined" ? location.origin : "")).trim();
    const cors = source
        ? `请用 --enable-cors-header ${source} 启动 ComfyUI（来源需与浏览器地址栏完全一致）`
        : "请用 --enable-cors-header <画布来源> 启动 ComfyUI（来源需与浏览器地址栏完全一致）";
    return `无法连接本机 ComfyUI（127.0.0.1:8188）。请确认 ComfyUI 已启动；若浏览器因跨域拦截，${cors}。`;
}

export function runErrorText(cause: unknown, origin?: string) {
    if (cause instanceof ComfyConnectionError) return connectionErrorText(origin);
    if (cause instanceof SyntaxError) return "ComfyUI 返回了无法识别的响应，请确认本机服务运行正常。";
    const message = cause instanceof Error ? cause.message.trim() : "";
    if (!message) return "ComfyUI 运行失败，请重试。";
    if (/failed to fetch|fetch failed|networkerror|load failed|econnrefused|err_connection|err_failed|network request failed/i.test(message)) return connectionErrorText(origin);
    return message;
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

export function fields(graph: Workflow): WorkflowField[] {
    return Object.entries(graph).flatMap(([nodeId, node]) =>
        Object.entries(node.inputs).flatMap(([key, value]) => {
            if (typeof value !== "string" && typeof value !== "boolean" && typeof value !== "number") return [];
            const title = node._meta?.title || node.class_type;
            return [{ id: JSON.stringify([nodeId, key]), label: `#${nodeId} ${title} · ${key}`, value }];
        })
    );
}

// 手动运行按最新的上游内容、参数覆盖与绑定计算，不使用面板打开时的旧快照。
export function resolveValues(list: readonly WorkflowField[], overrides: TextMap, bindings: TextMap, nodes: readonly ValueNode[]): TextMap {
    const values: TextMap = {};
    for (const field of list) {
        const binding = bindings[field.id];
        if (binding) {
            const node = nodes.find(item => item.id === binding && item.type === "text");
            if (!node) throw new Error(`字段「${field.label}」绑定的文本节点已断开或删除，请重新连接或选择。`);
            values[field.id] = typeof node.metadata?.content === "string" ? node.metadata.content : "";
        } else {
            values[field.id] = Object.hasOwn(overrides, field.id) ? overrides[field.id] : String(field.value);
        }
    }
    return values;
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

export function comfyErrorDetail(data: unknown): string {
    if (!record(data)) return "";
    const nodeErrors = record(data.node_errors) ? data.node_errors : null;
    if (nodeErrors) {
        const details = Object.entries(nodeErrors).flatMap(([nodeId, info]) => {
            if (!record(info)) return [];
            const cls = typeof info.class_type === "string" ? info.class_type : "";
            const errors = Array.isArray(info.errors) ? info.errors : [];
            return errors.flatMap(error => {
                if (!record(error)) return [];
                const message = typeof error.message === "string" ? error.message.trim() : "";
                const extra = typeof error.details === "string" ? error.details.trim() : "";
                if (!message && !extra) return [];
                return [`#${nodeId}${cls ? ` ${cls}` : ""}：${message}${extra ? `（${extra}）` : ""}`];
            });
        });
        if (details.length) return details.join("；");
    }
    const error = record(data.error) ? data.error : null;
    if (error) {
        const message = typeof error.message === "string" ? error.message.trim() : "";
        const extra = typeof error.details === "string" ? error.details.trim() : "";
        if (message) return extra ? `${message}（${extra}）` : message;
        if (extra) return extra;
    }
    return typeof data.error === "string" ? data.error.trim() : "";
}

async function request(path: string, signal: AbortSignal, body?: string) {
    signal.throwIfAborted();
    let response: Response;
    try {
        response = await fetch(COMFY_ORIGIN + path, {
            signal,
            redirect: "error",
            credentials: "omit",
            ...(body && { method: "POST", headers: { "Content-Type": "application/json" }, body }),
        });
    } catch (cause) {
        if (signal.aborted) throw cause;
        throw new ComfyConnectionError(cause);
    }
    if (!response.ok) {
        const data = await response.json().catch(() => null);
        throw new Error(comfyErrorDetail(data) || `ComfyUI 请求失败（HTTP ${response.status}）`);
    }
    return response;
}

const IMAGE_MIME_BY_EXT: Record<string, string> = {
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    webp: "image/webp",
    gif: "image/gif",
    bmp: "image/bmp",
    avif: "image/avif",
    tif: "image/tiff",
    tiff: "image/tiff",
};

function sniffImageMime(bytes: Uint8Array): string | undefined {
    if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
    if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
    if (bytes.length >= 6 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) return "image/gif";
    if (bytes.length >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return "image/webp";
    if (bytes.length >= 2 && bytes[0] === 0x42 && bytes[1] === 0x4d) return "image/bmp";
    if (bytes.length >= 12 && bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70 && (bytes[8] === 0x61 && bytes[9] === 0x76 && bytes[10] === 0x69 || bytes[8] === 0x61 && bytes[9] === 0x76 && bytes[10] === 0x69 && bytes[11] === 0x66)) return "image/avif";
    return undefined;
}

/** 兼容文件头缺失或返回 application/octet-stream 的本地 ComfyUI / 反向代理。 */
export function imageMimeType(contentType: string | null | undefined, filename: string, bytes: Uint8Array): string | undefined {
    const declared = (contentType ?? "").split(";")[0].trim().toLowerCase();
    if (declared.startsWith("image/")) return declared;
    const generic = !declared || declared === "application/octet-stream" || declared === "binary/octet-stream" || declared === "application/x-download";
    if (!generic) return undefined;
    const sniffed = sniffImageMime(bytes);
    if (sniffed) return sniffed;
    const ext = filename.includes(".") ? filename.split(".").pop()!.toLowerCase() : "";
    return IMAGE_MIME_BY_EXT[ext];
}

async function images(outputs: Record<string, { images?: { filename: string; subfolder: string; type: string }[] }>, signal: AbortSignal) {
    const result: Blob[] = [];
    for (const output of Object.values(outputs)) {
        for (const { filename, subfolder, type } of output?.images ?? []) {
            if (type !== "output") continue;
            const query = new URLSearchParams({ filename, subfolder: subfolder || "", type });
            const response = await request("/view?" + query, signal);
            const buffer = await response.arrayBuffer();
            const mime = imageMimeType(response.headers.get("content-type"), filename, new Uint8Array(buffer));
            if (!mime) throw new Error("ComfyUI 返回的文件不是图片。");
            result.push(new Blob([buffer], { type: mime }));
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
                const message = typeof error?.[1]?.exception_message === "string" ? error[1].exception_message.trim() : "";
                const node = typeof error?.[1]?.node_type === "string" ? `#${error[1].node_id ?? ""} ${error[1].node_type}`.trim() : "";
                throw new Error(message ? (node ? `${node}：${message}` : message) : "ComfyUI 执行失败或已中止。");
            }
            return images(job.outputs ?? {}, signal);
        }
    }
}
