import { create } from "zustand";
import { createStoredSkill, deleteStoredSkill, loadStoredSkills, setStoredSkillEnabled, updateStoredSkill } from "@workbench/lib/agent/skill-storage";
import type { ManagedSkill, SkillInput } from "@workbench/lib/agent/skills";

type SkillStore = {
    skills: ManagedSkill[];
    loading: boolean;
    loaded: boolean;
    error: string;
    pendingInsert: string | null;
    loadSkills: () => Promise<void>;
    createSkill: (input: SkillInput) => Promise<ManagedSkill>;
    updateSkill: (name: string, input: SkillInput) => Promise<ManagedSkill>;
    deleteSkill: (name: string) => Promise<void>;
    setEnabled: (name: string, enabled: boolean) => Promise<void>;
    requestInsert: (text: string) => void;
    consumeInsert: () => string | null;
};

export const useAgentSkillStore = create<SkillStore>((set, get) => ({
    skills: [],
    loading: false,
    loaded: false,
    error: "",
    pendingInsert: null,
    loadSkills: async () => {
        if (get().loading) return;
        set({ loading: true, error: "" });
        try {
            const skills = await loadStoredSkills();
            set({ skills, loading: false, loaded: true, error: "" });
        } catch (error) {
            set({ loading: false, loaded: true, error: error instanceof Error ? error.message : "load failed" });
        }
    },
    createSkill: async (input) => {
        const { skills, skill } = await createStoredSkill(input);
        set({ skills, error: "" });
        return skill;
    },
    updateSkill: async (name, input) => {
        const { skills, skill } = await updateStoredSkill(name, input);
        set({ skills, error: "" });
        return skill;
    },
    deleteSkill: async (name) => {
        const { skills } = await deleteStoredSkill(name);
        set({ skills, error: "" });
    },
    setEnabled: async (name, enabled) => {
        const { skills } = await setStoredSkillEnabled(name, enabled);
        set({ skills, error: "" });
    },
    requestInsert: (text) => set({ pendingInsert: text }),
    consumeInsert: () => {
        const text = get().pendingInsert;
        set({ pendingInsert: null });
        return text;
    },
}));
