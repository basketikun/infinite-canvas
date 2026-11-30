import { useEffect, useRef } from "react";
import { Sparkles } from "lucide-react";

import { canvasThemes } from "@workbench/lib/canvas-theme";
import { filterSkills, skillLabel, type ManagedSkill } from "@workbench/lib/agent/skills";
import { useSkillText } from "@workbench/lib/agent/skill-i18n";

export function AgentSkillPicker({
    query,
    skills,
    activeIndex,
    theme,
    onHover,
    onSelect,
}: {
    query: string;
    skills: readonly ManagedSkill[];
    activeIndex: number;
    theme: (typeof canvasThemes)[keyof typeof canvasThemes];
    onHover: (index: number) => void;
    onSelect: (skill: ManagedSkill) => void;
}) {
    const t = useSkillText();
    const matches = filterSkills(skills, query, true);
    const activeRef = useRef<HTMLButtonElement>(null);
    useEffect(() => {
        activeRef.current?.scrollIntoView({ block: "nearest" });
    }, [activeIndex, query]);
    return (
        <div className="absolute inset-x-0 bottom-full z-20 mb-2 overflow-hidden rounded-xl border shadow-lg" style={{ background: theme.node.panel, borderColor: theme.node.stroke, color: theme.node.text }} role="listbox" aria-label={t("selectSkill")}>
            {matches.length ? matches.map((skill, index) => (
                <button
                    key={skill.name}
                    ref={index === activeIndex ? activeRef : undefined}
                    type="button"
                    role="option"
                    aria-selected={index === activeIndex}
                    className="flex w-full min-w-0 items-start gap-2.5 px-3 py-2 text-left text-sm transition"
                    style={{ background: index === activeIndex ? theme.toolbar.activeBg : undefined, color: index === activeIndex ? theme.toolbar.activeText : theme.node.text }}
                    onMouseEnter={() => onHover(index)}
                    onMouseDown={(event) => { event.preventDefault(); onSelect(skill); }}
                >
                    <span className="mt-0.5 grid size-8 shrink-0 place-items-center"><Sparkles className="size-4" /></span>
                    <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{skillLabel(skill)}</span>
                        <span className="mt-0.5 block truncate text-xs" style={{ color: index === activeIndex ? undefined : theme.node.muted }}>{skill.shortDescription || skill.description || `/${skill.name}`}</span>
                    </span>
                </button>
            )) : <div className="px-3 py-6 text-center text-xs" style={{ color: theme.node.muted }}>{skills.some((skill) => skill.enabled) ? t("noMatch") : t("noEnabled")}</div>}
        </div>
    );
}

export function skillPickerMatches(skills: readonly ManagedSkill[], query: string) {
    return filterSkills(skills, query, true);
}
