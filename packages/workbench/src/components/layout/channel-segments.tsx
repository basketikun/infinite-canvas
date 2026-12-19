import { AnimatePresence, LayoutGroup, motion } from "motion/react";
import { useId, useState } from "react";
import { MOTION_TAB_SPRING } from "@workbench/components/ui/react-bits";

export function ChannelSegments<T extends string>({ label, options, labels, value, onChange }: { label: string; options: readonly T[]; labels: Record<NoInfer<T>, string>; value: T; onChange: (next: T) => void }) {
    const name = useId();
    const [hovered, setHovered] = useState<T | null>(null);
    return <LayoutGroup id={`channel-segment-${name}`}>
        <div role="radiogroup" aria-label={label} className="flex rounded bg-(--channel-segment) p-0.5 text-(--channel-secondary)" onMouseLeave={() => setHovered(null)}>
            {options.map((option) => {
                const active = value === option;
                return <label key={option} className="relative cursor-pointer" onMouseEnter={() => setHovered(option)}>
                    <input type="radio" name={name} className="peer sr-only" value={option} checked={active} onChange={() => onChange(option)} />
                    <AnimatePresence>
                        {hovered === option && !active ? (
                            <motion.span layoutId={`channel-segment-hover-${name}`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ layout: MOTION_TAB_SPRING, opacity: { duration: 0.14 } }} aria-hidden="true" className="pointer-events-none absolute inset-0 rounded-sm bg-foreground/[0.05]" />
                        ) : null}
                    </AnimatePresence>
                    {active ? <motion.span layoutId={`channel-segment-${name}`} transition={MOTION_TAB_SPRING} aria-hidden="true" className="pointer-events-none absolute inset-0 rounded-sm bg-(--workbench-elevated-panel) shadow-sm" /> : null}
                    <span className="relative z-10 block rounded-sm px-[7px] leading-5 transition-colors duration-150 peer-checked:text-(--workbench-elevated-text) peer-focus-visible:outline-2 peer-focus-visible:outline-(--workbench-button-focus)">{labels[option]}</span>
                </label>;
            })}
        </div>
    </LayoutGroup>;
}
