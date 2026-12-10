import { nanoid } from "nanoid";
import { storage } from "@workbench/services/storage/runtime";
import { MAX_SKILL_COUNT, normalizeSkillInput, SkillError, type ManagedSkill, type SkillInput } from "./skills";

/** 网页工作台将 Skill 保存在浏览器本地存储，不依赖登录账号或远程 Skill API。 */
export const SKILL_STORAGE_KEY = "infinite-canvas:agent_skills:local";

type SkillBundle = { version: 1; skills: ManagedSkill[] };

let writeQueue: Promise<unknown> = Promise.resolve();

function enqueue<T>(work: () => Promise<T>) {
    const next = writeQueue.then(work, work);
    writeQueue = next.then(() => undefined, () => undefined);
    return next;
}

export function parseSkillBundle(raw: unknown): ManagedSkill[] {
    if (raw == null || raw === "") return [];
    const value = typeof raw === "string" ? JSON.parse(raw) as unknown : raw;
    if (!value || typeof value !== "object") return [];
    const bundle = value as Partial<SkillBundle>;
    if (bundle.version !== 1 || !Array.isArray(bundle.skills)) return [];
    return bundle.skills.filter((item): item is ManagedSkill => (
        Boolean(item && typeof item === "object" && typeof item.name === "string" && typeof item.description === "string" && typeof item.instructions === "string")
    ));
}

async function readLocal() {
    try {
        return parseSkillBundle(await storage.state.getItem(SKILL_STORAGE_KEY));
    } catch {
        return [];
    }
}

async function writeLocal(skills: ManagedSkill[]) {
    const bundle: SkillBundle = { version: 1, skills };
    await storage.state.setItem(SKILL_STORAGE_KEY, JSON.stringify(bundle));
}

export function loadStoredSkills() {
    return enqueue(async () => readLocal());
}

export function createStoredSkill(input: SkillInput) {
    return enqueue(async () => {
        const skills = await readLocal();
        if (skills.length >= MAX_SKILL_COUNT) throw new SkillError("Skill 数量已达上限", "limit");
        const fields = normalizeSkillInput(input);
        if (skills.some((item) => item.name === fields.name)) throw new SkillError("同名 Skill 已存在", "conflict");
        const now = new Date().toISOString();
        const skill: ManagedSkill = { ...fields, enabled: true, createdAt: now, updatedAt: now, revision: nanoid() };
        const next = [...skills, skill];
        await writeLocal(next);
        return { skills: next, skill };
    });
}

export function updateStoredSkill(name: string, input: SkillInput) {
    return enqueue(async () => {
        const skills = await readLocal();
        const index = skills.findIndex((item) => item.name === name);
        if (index < 0) throw new SkillError("Skill 不存在", "missing");
        const fields = normalizeSkillInput(input, name);
        const current = skills[index];
        const skill: ManagedSkill = { ...current, ...fields, name: current.name, updatedAt: new Date().toISOString(), revision: nanoid() };
        const next = skills.map((item, i) => i === index ? skill : item);
        await writeLocal(next);
        return { skills: next, skill };
    });
}

export function setStoredSkillEnabled(name: string, enabled: boolean) {
    return enqueue(async () => {
        const skills = await readLocal();
        const index = skills.findIndex((item) => item.name === name);
        if (index < 0) throw new SkillError("Skill 不存在", "missing");
        const skill: ManagedSkill = { ...skills[index], enabled, updatedAt: new Date().toISOString(), revision: nanoid() };
        const next = skills.map((item, i) => i === index ? skill : item);
        await writeLocal(next);
        return { skills: next, skill };
    });
}

export function deleteStoredSkill(name: string) {
    return enqueue(async () => {
        const skills = await readLocal();
        if (!skills.some((item) => item.name === name)) throw new SkillError("Skill 不存在", "missing");
        const next = skills.filter((item) => item.name !== name);
        await writeLocal(next);
        return { skills: next };
    });
}
