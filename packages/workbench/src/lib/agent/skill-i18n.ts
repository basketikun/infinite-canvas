import { useEffect, useState } from "react";

export type AgentLocale = "zh" | "en";

const ZH = {
    tabSkills: "技能",
    title: "技能",
    description: "在对话里输入 / 调用 Skill。Skill 会保存在当前浏览器本地，可随时启用或停用。",
    create: "新建",
    edit: "编辑",
    delete: "删除",
    use: "使用",
    save: "保存",
    cancel: "取消",
    enable: "启用",
    disable: "停用",
    search: "搜索技能",
    empty: "还没有 Skill。新建后会保存在当前浏览器，之后可在对话中用 / 调用。",
    noMatch: "没有匹配的 Skill",
    noEnabled: "没有已启用的 Skill",
    loading: "正在读取 Skill…",
    name: "名称",
    nameHint: "小写字母、数字和连字符，保存后不可更改",
    displayName: "显示名称",
    summary: "简介",
    descriptionField: "说明",
    instructions: "正文",
    defaultPrompt: "默认提示",
    defaultPromptHint: "选中该 Skill 时，若输入框为空会自动填入",
    required: "必填",
    created: "已创建 Skill",
    updated: "已更新 Skill",
    deleted: "已删除 Skill",
    enabledOn: "已启用",
    enabledOff: "已停用",
    saveFailed: "保存 Skill 失败，请检查浏览器存储后重试",
    loadFailed: "无法读取 Skill，请检查浏览器存储后重试",
    deleteTitle: "删除这个 Skill？",
    deleteDescription: "删除后不可恢复。已保存在历史对话里的调用记录不受影响。",
    selectSkill: "选择 Skill",
    placeholder: "告诉我你想做什么，输入 / 使用技能…",
    invoked: "已调用",
    editorCreate: "新建 Skill",
    editorEdit: "编辑 Skill",
} as const;

const EN: { [K in keyof typeof ZH]: string } = {
    tabSkills: "Skills",
    title: "Skills",
    description: "Type / in chat to invoke a Skill. Skills are saved locally in this browser and can be enabled or disabled at any time.",
    create: "New",
    edit: "Edit",
    delete: "Delete",
    use: "Use",
    save: "Save",
    cancel: "Cancel",
    enable: "Enable",
    disable: "Disable",
    search: "Search skills",
    empty: "No skills yet. New skills are saved in this browser, then you can type / in chat to invoke them.",
    noMatch: "No matching skills",
    noEnabled: "No enabled skills",
    loading: "Loading skills…",
    name: "Name",
    nameHint: "Lowercase letters, numbers, and hyphens. The name cannot be changed later.",
    displayName: "Display name",
    summary: "Short description",
    descriptionField: "Description",
    instructions: "Instructions",
    defaultPrompt: "Default prompt",
    defaultPromptHint: "Filled in automatically when this skill is selected and the input is empty",
    required: "Required",
    created: "Skill created",
    updated: "Skill updated",
    deleted: "Skill deleted",
    enabledOn: "Enabled",
    enabledOff: "Disabled",
    saveFailed: "Could not save the skill. Check browser storage and try again.",
    loadFailed: "Could not load skills. Check browser storage and try again.",
    deleteTitle: "Delete this skill?",
    deleteDescription: "This cannot be undone. Invocations already saved in chat history are kept.",
    selectSkill: "Choose a skill",
    placeholder: "Tell me what you want to do. Type / to use a skill…",
    invoked: "Invoked",
    editorCreate: "New skill",
    editorEdit: "Edit skill",
};

const DICT = { zh: ZH, en: EN };

export function getAgentLocale(): AgentLocale {
    if (typeof document !== "undefined") {
        const lang = document.documentElement.lang || "";
        if (lang.toLowerCase().startsWith("en")) return "en";
        try {
            const query = new URLSearchParams(window.location.search).get("locale") || "";
            if (query.toLowerCase().startsWith("en")) return "en";
        } catch { /* ignore */ }
    }
    return "zh";
}

export function skillText(key: keyof typeof ZH, locale = getAgentLocale()) {
    return DICT[locale][key];
}

export function useSkillText() {
    const [locale, setLocale] = useState(getAgentLocale);
    useEffect(() => {
        const sync = () => setLocale(getAgentLocale());
        const observer = new MutationObserver(sync);
        observer.observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });
        window.addEventListener("languagechange", sync);
        return () => {
            observer.disconnect();
            window.removeEventListener("languagechange", sync);
        };
    }, []);
    return (key: keyof typeof ZH) => DICT[locale][key];
}
