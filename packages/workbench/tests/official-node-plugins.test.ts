import assert from "node:assert/strict";
import { test } from "node:test";
import { isOfficialNodePlugin, officialPluginEnabled, OFFICIAL_NODE_PLUGIN_IDS } from "../src/lib/plugins/official-node-plugins";

test("网页工作台默认启用官方节点插件", () => {
    assert.deepEqual([...OFFICIAL_NODE_PLUGIN_IDS], ["multi-format-renderer", "panorama", "sticky-note"]);
    for (const id of OFFICIAL_NODE_PLUGIN_IDS) {
        assert.equal(isOfficialNodePlugin(id), true);
        assert.equal(officialPluginEnabled(id), true);
    }
    assert.equal(isOfficialNodePlugin("themes"), false);
    assert.equal(officialPluginEnabled("themes"), false);
});

test("用户关闭过的官方插件不会被再次自动启用", () => {
    assert.equal(officialPluginEnabled("sticky-note", { "sticky-note": false }), false);
    assert.equal(officialPluginEnabled("sticky-note", { "sticky-note": true }), true);
    assert.equal(officialPluginEnabled("panorama", { "sticky-note": false }), true);
});
