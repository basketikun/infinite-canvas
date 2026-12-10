import assert from "node:assert/strict";
import { test } from "node:test";
import { applyInvokedSkills, appendSkillMention, filterSkills, insertSkillMention, normalizeSkillName, parseSkillMentions, resolveInvokedSkills, slashCommandAt, uniqueMentionNames, type ManagedSkill } from "../src/lib/agent/skills.ts";

function skill(name: string, extra: Partial<ManagedSkill> = {}): ManagedSkill {
    return {
        name,
        description: `${name} description`,
        instructions: `Do the ${name} work.`,
        enabled: true,
        createdAt: "2026-11-29T00:00:00.000Z",
        updatedAt: "2026-11-29T00:00:00.000Z",
        revision: "r1",
        ...extra,
    };
}

test("normalizeSkillName accepts kebab-case names", () => {
    assert.equal(normalizeSkillName("Summarize-Canvas"), "summarize-canvas");
    assert.throws(() => normalizeSkillName("Bad Name"), /名称只能使用/);
    assert.throws(() => normalizeSkillName(""), /请填写/);
});

test("parseSkillMentions finds /name and $name after whitespace, not in URLs", () => {
    const mentions = parseSkillMentions("please /summarize-canvas and $other-skill https://example.com/foo");
    assert.deepEqual(mentions.map((item) => item.name), ["summarize-canvas", "other-skill"]);
});

test("resolveInvokedSkills skips disabled and unknown names", () => {
    const skills = [skill("summarize-canvas"), skill("disabled-skill", { enabled: false })];
    const invoked = resolveInvokedSkills("/summarize-canvas /disabled-skill /missing", skills);
    assert.deepEqual(invoked.map((item) => item.name), ["summarize-canvas"]);
});

test("applyInvokedSkills injects instructions into the model prompt", () => {
    const text = applyInvokedSkills("整理节点", [skill("summarize-canvas", { displayName: "总结画布", instructions: "先读取画布再总结。" })]);
    assert.match(text, /用户明确调用了以下 Skill/);
    assert.match(text, /总结画布（summarize-canvas）/);
    assert.match(text, /先读取画布再总结。/);
    assert.match(text, /用户请求：\n整理节点/);
});

test("slashCommandAt detects an in-progress / query", () => {
    assert.deepEqual(slashCommandAt("hello /sum", "hello /sum".length), { start: 6, query: "sum" });
    assert.equal(slashCommandAt("https://example.com", 19), null);
    assert.equal(slashCommandAt("hello", 5), null);
});

test("insertSkillMention replaces the / query and can fill the default prompt", () => {
    const inserted = insertSkillMention("/sum", 4, skill("summarize-canvas", { defaultPrompt: "请总结当前画布" }));
    assert.equal(inserted.text, "/summarize-canvas 请总结当前画布");
    const mid = insertSkillMention("note /sum more", 9, skill("summarize-canvas"));
    assert.equal(mid.text, "note /summarize-canvas more");
});

test("appendSkillMention does not duplicate an existing mention", () => {
    const first = appendSkillMention("", skill("summarize-canvas", { defaultPrompt: "请总结" }));
    assert.equal(first, "/summarize-canvas 请总结");
    const second = appendSkillMention(first, skill("summarize-canvas"));
    assert.equal(second, first);
});

test("filterSkills matches name and description and can hide disabled skills", () => {
    const skills = [skill("summarize-canvas", { displayName: "总结" }), skill("style-guide", { enabled: false, description: "tone of voice" })];
    assert.equal(filterSkills(skills, "总结").length, 1);
    assert.equal(filterSkills(skills, "tone", true).length, 0);
    assert.equal(uniqueMentionNames("/style-guide /style-guide").length, 1);
});

