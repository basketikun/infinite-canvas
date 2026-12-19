import { useId, useState } from "react";
import { AnimatePresence, LayoutGroup, motion } from "motion/react";
import { Puzzle, X } from "lucide-react";
import type { PluginMenuItem, PluginMenuTarget } from "@infinite-canvas/plugin-sdk";
import { MOTION_EASE, MOTION_TAB_SPRING } from "@workbench/components/ui/react-bits";
import { usePluginMenu } from "@workbench/hooks/use-plugin-menu";

export function CanvasMenuContent({ target, items: defaults, title, onClose }: { target: PluginMenuTarget; items: PluginMenuItem[]; title?: string; onClose: () => void }) {
    const menuId = useId();
    const [hoveredId, setHoveredId] = useState<string | null>(null);
    const { items, theme, execute, renderItemContent } = usePluginMenu(target, defaults, onClose);
    return <>
        {title ? <div className="mb-1 flex min-h-8 items-center justify-between pl-2.5 pr-1">
            <span className="text-xs font-medium" style={{ color: theme.node.muted }}>{title}</span>
            <button type="button" className="grid size-7 place-items-center rounded-md opacity-55 transition-all duration-150 hover:bg-black/5 hover:opacity-100 active:scale-95 dark:hover:bg-white/10" onClick={onClose} aria-label="关闭"><X className="size-4" /></button>
        </div> : null}
        <LayoutGroup id={`canvas-menu-${menuId}`}>
            <div className="grid min-w-0 grid-cols-1 gap-0.5" onMouseLeave={() => setHoveredId(null)}>
                {items.map((item, index) => item.type === "separator" ? <div key={item.id} role="separator" className="my-1 border-t" style={{ borderColor: theme.toolbar.border }} /> : item.type === "content" ? <div key={item.id} className="min-w-0" data-canvas-content={item.id}>{renderItemContent(item)}</div> : <motion.button
                    key={item.id}
                    type="button"
                    disabled={item.disabled}
                    title={item.tooltip}
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.16, delay: Math.min(index * 0.018, 0.12), ease: MOTION_EASE }}
                    className={`relative flex w-full min-w-0 cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-[color,transform] duration-150 active:scale-[0.98] motion-reduce:active:scale-100 focus-visible:bg-black/5 disabled:cursor-not-allowed disabled:opacity-40 dark:focus-visible:bg-white/10 ${item.description ? "min-h-14" : "min-h-9"}`}
                    style={{ color: item.danger ? "var(--destructive)" : theme.node.text }}
                    onMouseEnter={() => { if (!item.disabled) setHoveredId(item.id); }}
                    onClick={() => execute(item)}
                >
                    <AnimatePresence>
                        {hoveredId === item.id && !item.disabled ? (
                            <motion.span
                                layoutId={`canvas-menu-hover-${menuId}`}
                                initial={{ opacity: 0 }}
                                animate={{ opacity: 1 }}
                                exit={{ opacity: 0 }}
                                transition={{ layout: MOTION_TAB_SPRING, opacity: { duration: 0.14 } }}
                                aria-hidden="true"
                                className="pointer-events-none absolute inset-0 rounded-lg bg-black/5 dark:bg-white/10"
                            />
                        ) : null}
                    </AnimatePresence>
                    <span className="relative z-10 grid size-5 shrink-0 place-items-center text-sm leading-5 [&>svg]:size-4" style={{ color: item.danger ? "inherit" : theme.node.muted }}>{item.icon ?? <Puzzle />}</span>
                    <span className="relative z-10 min-w-0 flex-1">
                        <span className={`block break-words font-medium leading-5 ${title ? "text-sm" : "text-xs"}`}>{item.title}</span>
                        {item.description ? <span className="mt-0.5 block whitespace-normal break-words text-xs leading-4" style={{ color: theme.node.muted }}>{item.description}</span> : null}
                    </span>
                    {item.shortcut ? <span className="relative z-10 ml-6 shrink-0 text-xs leading-5 opacity-45">{item.shortcut}</span> : null}
                </motion.button>)}
            </div>
        </LayoutGroup>
    </>;
}
