import { useId, useState } from "react";
import { AnimatePresence, LayoutGroup, motion } from "motion/react";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@infinite-canvas/plugin-sdk/ui/tooltip";
import { Puzzle } from "lucide-react";
import type { PluginMenuItem, PluginMenuTarget } from "@infinite-canvas/plugin-sdk";
import { MOTION_TAB_SPRING } from "@workbench/components/ui/react-bits";
import { usePluginMenu } from "@workbench/hooks/use-plugin-menu";

export function CanvasToolbarContent({ target, items: defaults, showLabels }: { target: PluginMenuTarget; items: PluginMenuItem[]; showLabels: boolean }) {
    const toolbarId = useId();
    const [hoveredId, setHoveredId] = useState<string | null>(null);
    const { items, theme, execute, renderItemContent } = usePluginMenu(target, defaults);
    const nodeToolbar = target.location === "canvas.nodeToolbar";
    return <LayoutGroup id={`canvas-toolbar-${toolbarId}`}><TooltipProvider delayDuration={200} skipDelayDuration={0}><div className={`flex items-center ${nodeToolbar ? "" : "gap-1"}`} onMouseLeave={() => setHoveredId(null)}>{items.map((item) => {
        if (item.type === "separator") return <div key={item.id} role="separator" className="mx-1 h-6 w-px shrink-0" style={{ background: theme.toolbar.border }} />;
        if (item.type === "content") return <div key={item.id} className="inline-flex min-w-0 items-center" data-canvas-content={item.id}>{renderItemContent(item)}</div>;
        const button = <button
            type="button"
            data-canvas-action={item.id}
            aria-label={item.tooltip ?? item.title}
            aria-pressed={item.active}
            disabled={item.disabled}
            className={`relative inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg transition-[color,transform] duration-150 active:scale-[0.95] motion-reduce:active:scale-100 disabled:pointer-events-none disabled:opacity-40 [&_svg]:size-4 ${nodeToolbar ? "mx-1 h-9 px-2.5 text-[15px]" : "h-8 min-w-8 px-2 text-xs"}`}
            style={{ color: item.active && target.location === "canvas.zoomControls" ? theme.toolbar.activeText : item.danger ? "var(--destructive)" : theme.toolbar.item }}
            onMouseEnter={() => { if (!item.disabled) setHoveredId(item.id); }}
            onClick={() => execute(item)}
        >
            <AnimatePresence>
                {hoveredId === item.id && !item.active && !item.disabled ? (
                    <motion.span
                        layoutId={`canvas-toolbar-hover-${toolbarId}`}
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        transition={{ layout: MOTION_TAB_SPRING, opacity: { duration: 0.14 } }}
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 rounded-lg bg-black/5 dark:bg-white/10"
                    />
                ) : null}
            </AnimatePresence>
            <AnimatePresence>
                {item.active ? (
                    <motion.span
                        key="active"
                        initial={{ opacity: 0, scale: 0.92 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0, scale: 0.92 }}
                        transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 rounded-lg"
                        style={{ background: theme.toolbar.activeBg }}
                    />
                ) : null}
            </AnimatePresence>
            <span className="relative z-10 inline-flex items-center gap-2">
                {item.icon ?? <Puzzle />}
                {(item.showLabel ?? showLabels) ? <span>{item.title}</span> : null}
            </span>
        </button>;
        return <Tooltip key={item.id}>
            <TooltipTrigger asChild data-canvas-no-zoom>
                {item.disabled ? <span role="button" tabIndex={0} aria-disabled aria-label={item.tooltip ?? item.title} aria-pressed={item.active} className="inline-flex shrink-0 cursor-not-allowed rounded-lg">{button}</span> : button}
            </TooltipTrigger>
            <TooltipContent side="top" className="z-[1100]" data-canvas-no-zoom>{item.tooltip ?? item.title}</TooltipContent>
        </Tooltip>;
    })}</div></TooltipProvider></LayoutGroup>;
}
