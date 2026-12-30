import test from "node:test";
import assert from "node:assert/strict";
import { buildResultImageNodes, fitImageSize, nextPosition, readWorkflowOutputs, resolveWorkflowOutputResource } from "../src/output.ts";

const image = { url: "blob:first", storageKey: "image:1", width: 1280, height: 720, bytes: 1234, mimeType: "image/png" };

test("图片节点尺寸限制在 640 内，缺失尺寸使用默认值", () => {
    assert.deepEqual(fitImageSize(1280, 720), { width: 640, height: 360 });
    assert.deepEqual(fitImageSize(320, 200), { width: 320, height: 200 });
    assert.deepEqual(fitImageSize(0, 0), { width: 340, height: 240 });
});

test("结果节点从不重叠位置顺延", () => {
    const occupied = [{ x: 0, y: 0, width: 300, height: 170 }];
    const first = nextPosition(occupied, 396, 0, 200, 120);
    assert.deepEqual(first, { x: 396, y: 0 });
    occupied.push({ ...first, width: 200, height: 120 });
    const second = nextPosition(occupied, 396, 0, 200, 120);
    assert.deepEqual(second, { x: 396, y: 144 });
});

test("运行结果生成图片节点、输出元数据并支持多张命名", () => {
    const occupied = [{ x: 0, y: 0, width: 300, height: 170 }];
    const ids = ["image-a", "image-b"];
    const { nodes, outputs } = buildResultImageNodes(
        [image, { ...image, url: "blob:second", storageKey: "image:2", width: 320, height: 200 }],
        { x: 0, y: 0, width: 300, height: 170 },
        occupied,
        () => ids.shift()!,
    );
    assert.equal(nodes.length, 2);
    assert.equal(nodes[0].id, "image-a");
    assert.equal(nodes[0].type, "image");
    assert.equal(nodes[0].title, "ComfyUI 结果 1");
    assert.deepEqual(nodes[0].position, { x: 396, y: 0 });
    assert.equal(nodes[0].width, 640);
    assert.equal(nodes[0].height, 360);
    assert.deepEqual(nodes[0].metadata, {
        content: "blob:first",
        storageKey: "image:1",
        status: "success",
        naturalWidth: 1280,
        naturalHeight: 720,
        bytes: 1234,
        mimeType: "image/png",
    });
    assert.equal(nodes[1].title, "ComfyUI 结果 2");
    assert.deepEqual(nodes[1].position, { x: 396, y: 384 });
    assert.deepEqual(outputs, [
        { id: "image-a", content: "blob:first", storageKey: "image:1", naturalWidth: 1280, naturalHeight: 720, bytes: 1234, mimeType: "image/png" },
        { id: "image-b", content: "blob:second", storageKey: "image:2", naturalWidth: 320, naturalHeight: 200, bytes: 1234, mimeType: "image/png" },
    ]);
    const single = buildResultImageNodes([image], { x: 0, y: 0, width: 300, height: 170 }, occupied, () => "image-c");
    assert.equal(single.nodes[0].title, "ComfyUI 结果");
});

test("读取输出元数据时忽略损坏条目", () => {
    assert.deepEqual(readWorkflowOutputs(undefined), []);
    assert.deepEqual(readWorkflowOutputs({ outputs: "bad" }), []);
    assert.deepEqual(readWorkflowOutputs({ outputs: [null, { id: "x" }, { id: "a", storageKey: "image:a" }, { id: "b", content: "blob:b", naturalWidth: -1 }] }), [
        { id: "a", content: "", storageKey: "image:a", naturalWidth: 0, naturalHeight: 0, bytes: 0, mimeType: "" },
        { id: "b", content: "blob:b", storageKey: undefined, naturalWidth: 0, naturalHeight: 0, bytes: 0, mimeType: "" },
    ]);
});

test("工作流节点作为上游时输出最近一次结果的图片资源", () => {
    const metadata = { outputs: [
        { id: "a", content: "blob:a", storageKey: "image:a", naturalWidth: 10, naturalHeight: 10, bytes: 1, mimeType: "image/png" },
        { id: "b", content: "blob:b", naturalWidth: 10, naturalHeight: 10, bytes: 1, mimeType: "image/png" },
    ] };
    const node = { type: "comfyui:workflow", metadata };
    assert.deepEqual(resolveWorkflowOutputResource(node), { kind: "image", storageKey: "image:a", url: "blob:a" });
    assert.deepEqual(resolveWorkflowOutputResource(node, "b"), { kind: "image", url: "blob:b" });
    assert.equal(resolveWorkflowOutputResource(node, "missing"), null);
    assert.equal(resolveWorkflowOutputResource({ type: "comfyui:workflow", metadata: { outputs: [] } }), null);
    assert.equal(resolveWorkflowOutputResource({ type: "image", metadata }), null);
});
