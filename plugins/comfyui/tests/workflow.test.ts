import test from "node:test";
import assert from "node:assert/strict";
import { parseWorkflow, fields, bind, runWorkflow } from "../src/workflow.ts";

const graph = parseWorkflow(JSON.stringify({
    "6": { class_type: "CLIPTextEncode", inputs: { text: "原始", clip: ["4", 1] } },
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
            messages: [["execution_error", { exception_message: "模型不可用" }]],
        } } });
    });
    await assert.rejects(runWorkflow(graph, {}, new AbortController().signal), /模型不可用/);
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

test("查询时断网直接报错，不重试或重提", async t => {
    const fetch = t.mock.method(globalThis, "fetch", async (url: string) => {
        if (url.endsWith("/prompt")) return Response.json({ prompt_id: "job" });
        throw new TypeError("Failed to fetch");
    });
    await assert.rejects(runWorkflow(graph, {}, new AbortController().signal), /Failed to fetch/);
    assert.equal(fetch.mock.callCount(), 2);
});
