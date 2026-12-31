import assert from "node:assert/strict";
import test from "node:test";
import type { PluginCanvas } from "@infinite-canvas/plugin-sdk";
import { taskFor, track } from "../src/setup.ts";

test("切换选中不影响任务，删除工作流节点中止等待并释放订阅", () => {
    let changed: (() => void) | undefined;
    const nodes = [{ id: "node", type: "comfyui:workflow" }];
    const canvas = {
        projectId: "project",
        getNodes: () => nodes,
        subscribe(listener: () => void) {
            changed = listener;
            return () => { changed = undefined; };
        },
    } as unknown as PluginCanvas;
    const controller = new AbortController();
    const key = JSON.stringify(["project", "node"]);
    const release = track(canvas, "node", controller);
    changed!();
    assert.equal(taskFor(key), controller);
    assert.equal(controller.signal.aborted, false);
    nodes.pop();
    changed!();
    assert.equal(controller.signal.aborted, true);
    release();
    assert.equal(taskFor(key), undefined);
    assert.equal(changed, undefined);
});
