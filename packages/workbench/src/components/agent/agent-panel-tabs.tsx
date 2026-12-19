import type { ReactNode } from "react";
import { motion } from "motion/react";

import { canvasThemes } from "@workbench/lib/canvas-theme";
import { MOTION_TAB_SPRING } from "@workbench/components/ui/react-bits";

export function AgentPanelTabs<T extends string>({ value, items, theme, right, onChange }: { value: T; items: { value: T; label: string; icon: ReactNode }[]; theme: (typeof canvasThemes)[keyof typeof canvasThemes]; right?: ReactNode; onChange: (value: T) => void }) {
    return (
        <div className="border-b px-2" style={{ borderColor: theme.node.stroke }}>
            <div className="flex h-12 items-center gap-1">
                <nav className="flex min-w-0 flex-1 items-center justify-center gap-3 text-sm" role="tablist" aria-label="Agent 内容">
                    {items.map((item) => {
                        const active = value === item.value;
                        return (
                            <button key={item.value} type="button" role="tab" aria-label={item.label} aria-selected={active} className={`relative inline-flex h-12 min-w-8 shrink-0 items-center justify-center gap-1.5 px-1.5 transition-colors duration-150 ${active ? "font-medium" : "font-normal"}`} style={{ color: active ? theme.node.text : theme.node.muted }} onClick={() => onChange(item.value)}>
                                {item.icon}
                                <span>{item.label}</span>
                                {active ? <motion.span layoutId="agent-panel-tab-indicator" transition={MOTION_TAB_SPRING} aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 h-0.5 rounded-full" style={{ background: theme.node.text }} /> : null}
                            </button>
                        );
                    })}
                </nav>
                {right ? <div className="flex shrink-0 items-center gap-1">{right}</div> : null}
            </div>
        </div>
    );
}
