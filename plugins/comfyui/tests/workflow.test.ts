import test from "node:test";
import assert from "node:assert/strict";
import { ComfyConnectionError, bind, comfyErrorDetail, connectionErrorText, fields, imageMimeType, parseErrorText, parseWorkflow, resolveValues, runErrorText, runWorkflow } from "../src/workflow.ts";

const graph = parseWorkflow(JSON.stringify({
    "6": { class_type: "CLIPTextEncode", inputs: { text: "原始", clip: ["4", 1] }, _meta: { title: "正向提示词" } },
    "9": { class_type: "Example", inputs: { steps: 20, enabled: true } },
}));

test("拒绝普通工作流及缺少输入的节点", () => {
    for (const raw of ["null", "{}", '{"nodes":[]}', '{"1":{"class_type":"Test"}}']) {
        assert.throws(() => parseWorkflow(raw), /API/);
    }
});

test("仅覆盖标量，保留内部连线、原始类型与工作流", () => {
    const [text, steps, enabled] = fields(graph);
    const result = bind(graph, { [text.id]: "", [steps.id]: "0", [enabled.id]: "false" });
    assert.deepEqual(result["6"].inputs, { text: "", clip: ["4", 1] });
    assert.deepEqual(result["9"].inputs, { steps: 0, enabled: false });
    assert.equal(graph["9"].inputs.steps, 20);
    assert.throws(() => bind(graph, { [steps.id]: " " }), /数字/);
    assert.throws(() => bind(graph, { [enabled.id]: "no" }), /false/);
});

test("手动值与上游文本绑定按字段解析，绑定节点缺失时报错", () => {
    const [text, steps, enabled] = fields(graph);
    const values = resolveValues(
        fields(graph),
        { [steps.id]: "30" },
        { [text.id]: "text-1", [enabled.id]: "text-2" },
        [
            { id: "text-1", type: "text", metadata: { content: "上游提示词" } },
            { id: "text-2", type: "text", metadata: { content: "true" } },
            { id: "image-1", type: "image", metadata: { content: "忽略非文本节点" } },
        ],
    );
    assert.deepEqual(values, {
        [text.id]: "上游提示词",
        [steps.id]: "30",
        [enabled.id]: "true",
    });
    const bound = bind(graph, values);
    assert.equal(bound["6"].inputs.text, "上游提示词");
    assert.equal(bound["9"].inputs.steps, 30);
    assert.equal(bound["9"].inputs.enabled, true);
    const unbound = resolveValues(fields(graph), {}, {}, []);
    assert.deepEqual(unbound, Object.fromEntries(fields(graph).map(field => [field.id, String(field.value)])));
    assert.throws(
        () => resolveValues(fields(graph), {}, { [text.id]: "missing" }, []),
        /正向提示词.*断开或删除/,
    );
});

test("提交一次，按任务读取历史并仅下载正式输出", async t => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const calls: string[] = [];
    t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
        const { origin, pathname, searchParams } = new URL(url);
        assert.equal(origin, "http://127.0.0.1:8188");
        calls.push(pathname);
        if (pathname === "/prompt") {
            assert.equal(JSON.parse(String(init.body)).prompt["6"].inputs.text, "上游");
            return Response.json({ prompt_id: "job" });
        }
        if (pathname === "/history/job" && calls.length === 2) return Response.json({});
        if (pathname === "/history/job") return Response.json({
            job: { status: { completed: true, status_str: "success" }, outputs: {
                "9": { images: [{ type: "temp" }, { type: "output", filename: "a & b.png", subfolder: "子目录" }] },
            } },
        });
        assert.equal(searchParams.get("filename"), "a & b.png");
        return new Response("image", { headers: { "Content-Type": "image/png" } });
    });
    const pending = runWorkflow(graph, { [fields(graph)[0].id]: "上游" }, new AbortController().signal);
    for (let i = 1; i <= 2; i++) {
        await new Promise(resolve => setImmediate(resolve));
        t.mock.timers.tick(4999);
        assert.equal(calls.length, i);
        t.mock.timers.tick(1);
    }
    const result = await pending;
    assert.equal(result.length, 1);
    assert.deepEqual(calls, ["/prompt", "/history/job", "/history/job", "/view"]);
});

test("上游执行失败时显示原因且不重复提交", async t => {
    const fetch = t.mock.method(globalThis, "fetch", async (url: string) => {
        if (url.endsWith("/prompt")) return Response.json({ prompt_id: "failed" });
        return Response.json({ failed: { status: {
            status_str: "error",
            messages: [["execution_error", { exception_message: "模型不可用", node_id: "3", node_type: "KSampler" }]],
        } } });
    });
    await assert.rejects(runWorkflow(graph, {}, new AbortController().signal), /#3 KSampler：模型不可用/);
    assert.equal(fetch.mock.callCount(), 2);
});

test("取消后不再提交工作流", async t => {
    const fetch = t.mock.method(globalThis, "fetch", async () => Response.error());
    await assert.rejects(runWorkflow(graph, {}, AbortSignal.abort()), { name: "AbortError" });
    assert.equal(fetch.mock.callCount(), 0);
});

test("等待期间停止，不再查询或重新提交", async t => {
    const controller = new AbortController();
    const fetch = t.mock.method(globalThis, "fetch", async () => Response.json({ prompt_id: "job" }));
    const pending = runWorkflow(graph, {}, controller.signal);
    await new Promise(resolve => setImmediate(resolve));
    controller.abort();
    await assert.rejects(pending, { name: "AbortError" });
    assert.equal(fetch.mock.callCount(), 1);
});

test("查询时断网转换为连接错误，不重试或重提", async t => {
    const fetch = t.mock.method(globalThis, "fetch", async (url: string) => {
        if (url.endsWith("/prompt")) return Response.json({ prompt_id: "job" });
        throw new TypeError("Failed to fetch");
    });
    await assert.rejects(runWorkflow(graph, {}, new AbortController().signal), (error: unknown) => {
        assert.ok(error instanceof ComfyConnectionError);
        assert.equal(error.cause instanceof TypeError, true);
        return true;
    });
    assert.equal(fetch.mock.callCount(), 2);
});

test("提交校验失败时提取节点错误详情", async t => {
    t.mock.method(globalThis, "fetch", async () => Response.json({
        error: { type: "prompt_outputs_failed_validation", message: "Prompt outputs failed validation", details: "" },
        node_errors: {
            "4": {
                class_type: "CheckpointLoaderSimple",
                errors: [{ message: "Value not in list", details: "ckpt_name: 'missing.ckpt' not in ['model.safetensors']" }],
            },
            "9": { class_type: "SaveImage", errors: [{ message: "Required input is missing", details: "images" }] },
        },
    }, { status: 400 }));
    await assert.rejects(
        runWorkflow(graph, {}, new AbortController().signal),
        /#4 CheckpointLoaderSimple：Value not in list（ckpt_name: 'missing.ckpt' not in \['model.safetensors'\]）；#9 SaveImage：Required input is missing（images）/,
    );
});

test("comfyErrorDetail 兼容无节点错误与字符串错误", () => {
    assert.equal(comfyErrorDetail({ error: { message: "出错了", details: "细节" } }), "出错了（细节）");
    assert.equal(comfyErrorDetail({ error: "纯文本错误" }), "纯文本错误");
    assert.equal(comfyErrorDetail(null), "");
});

test("View 返回 octet-stream 时按文件头或扩展名识别为图片", async t => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const webp = Uint8Array.from([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);
    t.mock.method(globalThis, "fetch", async (url: string) => {
        if (url.endsWith("/prompt")) return Response.json({ prompt_id: "job" });
        if (url.includes("/history/")) return Response.json({
            job: { status: { completed: true, status_str: "success" }, outputs: {
                "9": { images: [{ filename: "out.bin", subfolder: "", type: "output" }] },
            } },
        });
        return new Response(webp, { headers: { "Content-Type": "application/octet-stream" } });
    });
    const pending = runWorkflow(graph, {}, new AbortController().signal);
    await new Promise(resolve => setImmediate(resolve));
    t.mock.timers.tick(5000);
    const [blob] = await pending;
    assert.equal(blob.type, "image/webp");
    assert.deepEqual(new Uint8Array(await blob.arrayBuffer()), webp);
});

test("View 返回非图片内容时拒绝", async t => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    t.mock.method(globalThis, "fetch", async (url: string) => {
        if (url.endsWith("/prompt")) return Response.json({ prompt_id: "job" });
        if (url.includes("/history/")) return Response.json({
            job: { status: { completed: true, status_str: "success" }, outputs: {
                "9": { images: [{ filename: "out.png", subfolder: "", type: "output" }] },
            } },
        });
        return new Response("<html>login</html>", { headers: { "Content-Type": "text/html" } });
    });
    const pending = runWorkflow(graph, {}, new AbortController().signal);
    await new Promise(resolve => setImmediate(resolve));
    t.mock.timers.tick(5000);
    await assert.rejects(pending, /不是图片/);
});

test("imageMimeType 按类型、文件头与扩展名判断", () => {
    const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    assert.equal(imageMimeType("image/png; charset=binary", "x.bin", new Uint8Array()), "image/png");
    assert.equal(imageMimeType("application/octet-stream", "x.bin", png), "image/png");
    assert.equal(imageMimeType("", "x.webp", new Uint8Array()), "image/webp");
    assert.equal(imageMimeType("text/html", "x.png", png), undefined);
    assert.equal(imageMimeType("application/octet-stream", "x.txt", new Uint8Array()), undefined);
});

test("运行错误区分连接失败、解析失败与普通错误", () => {
    assert.equal(parseErrorText(new SyntaxError("bad")), "JSON 格式有误，请从 ComfyUI 导出 API 格式的工作流。");
    assert.equal(parseErrorText(new Error("请从 ComfyUI 导出 API 格式的工作流 JSON。")), "请从 ComfyUI 导出 API 格式的工作流 JSON。");
    const connection = runErrorText(new ComfyConnectionError(new TypeError("Failed to fetch")), "http://localhost:3000");
    assert.equal(connection, connectionErrorText("http://localhost:3000"));
    assert.match(connection, /--enable-cors-header http:\/\/localhost:3000/);
    assert.match(runErrorText(new TypeError("crypto.randomUUID is not a function")), /crypto\.randomUUID/);
    assert.equal(runErrorText(new SyntaxError("bad")), "ComfyUI 返回了无法识别的响应，请确认本机服务运行正常。");
    assert.equal(runErrorText(new Error("")), "ComfyUI 运行失败，请重试。");
    assert.match(runErrorText(new TypeError("Failed to fetch"), "http://localhost:4000"), /--enable-cors-header http:\/\/localhost:4000/);
});
