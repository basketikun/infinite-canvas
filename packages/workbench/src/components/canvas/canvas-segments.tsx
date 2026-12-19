import { AnimatePresence, LayoutGroup, motion } from "motion/react";
import { useId, useState, type ReactNode } from "react";
import { MOTION_TAB_SPRING } from "@workbench/components/ui/react-bits";

export function CanvasSegments<T extends string | number>({ label, value, options, onChange, block = false, compact = false }: { label: string; value: T; options: readonly { value: T; label: ReactNode; disabled?: boolean }[]; onChange: (next: T) => void; block?: boolean; compact?: boolean }) {
    const name = useId();
    const [hovered, setHovered] = useState<T | null>(null);
    return <LayoutGroup id={`canvas-segment-${name}`}>
        <div role="radiogroup" aria-label={label} className={`${block ? "flex w-full" : "inline-flex"} rounded-md bg-muted p-0.5`} onMouseLeave={() => setHovered(null)}>
            {options.map(option => {
                const active = value === option.value;
                return <label key={option.value} className={`relative min-w-0 ${block ? "flex-1" : ""} ${option.disabled ? "cursor-not-allowed" : "cursor-pointer"}`} onMouseEnter={() => { if (!option.disabled) setHovered(option.value); }}>
                    <input type="radio" name={name} className="peer sr-only" checked={active} disabled={option.disabled} onChange={() => onChange(option.value)} />
                    <AnimatePresence>
                        {hovered === option.value && !active && !option.disabled ? (
                            <motion.span layoutId={`canvas-segment-hover-${name}`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ layout: MOTION_TAB_SPRING, opacity: { duration: 0.14 } }} aria-hidden="true" className="pointer-events-none absolute inset-0 rounded bg-foreground/[0.05]" />
                        ) : null}
                    </AnimatePresence>
                    {active ? <motion.span layoutId={`canvas-segment-${name}`} transition={MOTION_TAB_SPRING} aria-hidden="true" className="pointer-events-none absolute inset-0 rounded bg-(--workbench-elevated-panel) shadow-sm" /> : null}
                    <span className={`relative z-10 flex items-center justify-center rounded transition-colors duration-150 peer-focus-visible:outline-2 peer-focus-visible:outline-(--workbench-button-focus) peer-disabled:opacity-40 ${compact ? "min-h-5 px-1.5 text-xs" : "min-h-7 px-2 text-sm"}`}>{option.label}</span>
                </label>;
            })}
        </div>
    </LayoutGroup>;
}
