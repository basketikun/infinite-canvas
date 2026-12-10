export const SKILL_NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const MAX_SKILL_NAME_LENGTH = 64;
export const MAX_SKILL_DESCRIPTION_LENGTH = 1024;
export const MAX_SKILL_INSTRUCTIONS_BYTES = 256 * 1024;
export const MAX_SKILL_DISPLAY_NAME_LENGTH = 64;
export const MAX_SKILL_DEFAULT_PROMPT_LENGTH = 1024;
export const MAX_SKILL_COUNT = 200;

export type ManagedSkill = {
    name: string;
    description: string;
    instructions: string;
    displayName?: string;
    shortDescription?: string;
    defaultPrompt?: string;
    enabled: boolean;
    createdAt: string;
    updatedAt: string;
    revision: string;
};

export type SkillInput = {
    name?: string;
    description: string;
    instructions: string;
    displayName?: string;
    shortDescription?: string;
    defaultPrompt?: string;
};

export type SkillMention = { name: string; start: number; end: number };

export class SkillError extends Error {
    override name = "SkillError";
    constructor(message: string, readonly code: "invalid" | "conflict" | "missing" | "limit") {
        super(message);
    }
}

function optionalText(value: string | undefined, max: number, label: string) {
    const text = value?.trim() || "";
    if (!text) return undefined;
    if (text.length > max) throw new SkillError(`${label}过长`, "invalid");
    return text;
}

export function normalizeSkillName(value: string) {
    const name = value.trim().toLowerCase();
    if (!name) throw new SkillError("请填写 Skill 名称", "invalid");
    if (name.length > MAX_SKILL_NAME_LENGTH) throw new SkillError("Skill 名称过长", "invalid");
    if (!SKILL_NAME_PATTERN.test(name)) throw new SkillError("名称只能使用小写字母、数字和连字符", "invalid");
    return name;
}

export function normalizeSkillInput(input: SkillInput, existingName?: string): Omit<ManagedSkill, "enabled" | "createdAt" | "updatedAt" | "revision"> {
    const name = existingName ?? normalizeSkillName(input.name ?? "");
    const description = input.description.trim();
    const instructions = input.instructions.trim();
    if (!description) throw new SkillError("请填写 Skill 说明", "invalid");
    if (description.length > MAX_SKILL_DESCRIPTION_LENGTH) throw new SkillError("Skill 说明过长", "invalid");
    if (!instructions) throw new SkillError("请填写 Skill 正文", "invalid");
    if (new TextEncoder().encode(instructions).length > MAX_SKILL_INSTRUCTIONS_BYTES) throw new SkillError("Skill 正文过长", "invalid");
    return {
        name,
        description,
        instructions,
        displayName: optionalText(input.displayName, MAX_SKILL_DISPLAY_NAME_LENGTH, "显示名称"),
        shortDescription: optionalText(input.shortDescription, 160, "简介"),
        defaultPrompt: optionalText(input.defaultPrompt, MAX_SKILL_DEFAULT_PROMPT_LENGTH, "默认提示"),
    };
}

/** 识别输入中显式调用的 `/name` 或 `$name`（需位于开头或空白之后，避免误伤 URL）。 */
export function parseSkillMentions(text: string): SkillMention[] {
    const mentions: SkillMention[] = [];
    const pattern = /(^|[\s])([/$])([a-z0-9]+(?:-[a-z0-9]+)*)(?![a-z0-9-])/g;
    for (const match of text.matchAll(pattern)) {
        const prefix = match[1] ?? "";
        const start = (match.index ?? 0) + prefix.length;
        const name = match[3];
        mentions.push({ name, start, end: start + 1 + name.length });
    }
    return mentions;
}

export function uniqueMentionNames(text: string) {
    const names: string[] = [];
    for (const mention of parseSkillMentions(text)) {
        if (!names.includes(mention.name)) names.push(mention.name);
    }
    return names;
}

export function resolveInvokedSkills(text: string, skills: readonly ManagedSkill[]) {
    const enabled = new Map(skills.filter((skill) => skill.enabled).map((skill) => [skill.name, skill]));
    const invoked: ManagedSkill[] = [];
    for (const name of uniqueMentionNames(text)) {
        const skill = enabled.get(name);
        if (skill && !invoked.some((item) => item.name === skill.name)) invoked.push(skill);
    }
    return invoked;
}

export function applyInvokedSkills(userText: string, skills: readonly ManagedSkill[]) {
    if (!skills.length) return userText;
    const blocks = skills.map((skill) => {
        const title = skill.displayName && skill.displayName !== skill.name ? `${skill.displayName}（${skill.name}）` : skill.name;
        const description = skill.description.trim();
        return `## ${title}\n${description}\n\n${skill.instructions.trim()}`.trim();
    }).join("\n\n");
    return `用户明确调用了以下 Skill，请严格遵循其说明完成本轮请求。不要执行未调用的 Skill。\n\n${blocks}\n\n---\n用户请求：\n${userText}`;
}

export function skillLabel(skill: Pick<ManagedSkill, "name" | "displayName">) {
    return skill.displayName?.trim() || skill.name;
}

/** 在光标前检测尚未完成的 `/` 指令。 */
export function slashCommandAt(text: string, cursor: number): { start: number; query: string } | null {
    if (cursor < 0 || cursor > text.length) return null;
    const before = text.slice(0, cursor);
    const match = before.match(/(^|[\s])\/([a-z0-9-]*)?$/i);
    if (!match) return null;
    const prefix = match[1] ?? "";
    const start = before.length - (match[0].length - prefix.length);
    return { start, query: (match[2] ?? "").toLowerCase() };
}

export function insertSkillMention(text: string, cursor: number, skill: ManagedSkill) {
    const command = slashCommandAt(text, cursor);
    const token = `/${skill.name}`;
    const defaultPrompt = skill.defaultPrompt?.trim();
    if (command) {
        const after = text.slice(cursor);
        const prefix = text.slice(0, command.start);
        const onlyToken = !prefix.trim() && !after.trim();
        if (onlyToken && defaultPrompt) {
            const filled = `${token} ${defaultPrompt}`;
            return { text: filled, cursor: filled.length };
        }
        const spacer = after.startsWith(" ") || !after ? "" : " ";
        const next = `${prefix}${token}${spacer}${after}`;
        return { text: next, cursor: prefix.length + token.length + spacer.length };
    }
    const needsSpaceBefore = text.length > 0 && !/\s$/.test(text);
    const addition = `${needsSpaceBefore ? " " : ""}${token}${defaultPrompt && !text.trim() ? ` ${defaultPrompt}` : ""}`;
    const next = `${text}${addition}`;
    return { text: next, cursor: next.length };
}

export function appendSkillMention(text: string, skill: ManagedSkill) {
    const token = `/${skill.name}`;
    if (!text.trim()) return skill.defaultPrompt?.trim() ? `${token} ${skill.defaultPrompt.trim()}` : token;
    if (uniqueMentionNames(text).includes(skill.name)) return text;
    return `${text.replace(/\s+$/, "")} ${token}`;
}

export function filterSkills(skills: readonly ManagedSkill[], query: string, enabledOnly = false) {
    const keyword = query.trim().toLowerCase();
    return skills.filter((skill) => {
        if (enabledOnly && !skill.enabled) return false;
        if (!keyword) return true;
        return [skill.name, skill.displayName, skill.description, skill.shortDescription].some((value) => value?.toLowerCase().includes(keyword));
    });
}

