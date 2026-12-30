import { useEffect, useRef, useState } from "react";
import { Ellipsis } from "lucide-react";
import type { ScopeBinding } from "@infinite-canvas/plugin-sdk/runtime";
import { Popover, PopoverContent, PopoverTrigger } from "@infinite-canvas/plugin-sdk/ui/popover";
import { UserStatusActions } from "@workbench/components/layout/user-status-actions";
import { canvasThemes } from "@workbench/lib/canvas-theme";
import { useThemeStore } from "@workbench/stores/use-theme-store";

export function CanvasTopBar({ canvasScope }: { canvasScope: ScopeBinding }) {
    const theme = canvasThemes[useThemeStore((state) => state.theme)];
    const [moreOpen, setMoreOpen] = useState(false);
    const moreButtonRef = useRef<HTMLButtonElement>(null);
    useEffect(() => {
        if (!moreOpen) return;
        const button = moreButtonRef.current;
        if (!button) return;
        const observer = new ResizeObserver(([entry]) => {
            if (entry && (entry.contentRect.width === 0 || entry.contentRect.height === 0)) setMoreOpen(false);
        });
        observer.observe(button);
        return () => observer.disconnect();
    }, [moreOpen]);
    return <div className="@container pointer-events-none absolute left-0 right-0 top-0 z-50 h-16">
        <div className="pointer-events-none flex h-full items-center justify-between gap-2 pl-1 pr-4 @max-[200px]:hidden">
            <div className="pointer-events-auto flex min-w-0 items-center gap-2">
                <UserStatusActions variant="canvas" region="canvas-leading" canvasScope={canvasScope} />
            </div>
            <div className="pointer-events-auto hidden items-center gap-1.5 @min-[720px]:flex">
                <UserStatusActions variant="canvas" canvasScope={canvasScope} />
            </div>
            <div className="pointer-events-auto @min-[720px]:hidden">
                <Popover open={moreOpen} onOpenChange={setMoreOpen}>
                    <PopoverTrigger asChild>
                        <button ref={moreButtonRef} type="button" aria-label="更多" title="更多" className="grid size-7 place-items-center rounded-full transition hover:bg-black/5 dark:hover:bg-white/10" style={{ color: theme.node.text }}>
                            <Ellipsis className="size-4" />
                        </button>
                    </PopoverTrigger>
                    <PopoverContent align="end" sideOffset={4} collisionPadding={8} aria-label="更多操作" data-canvas-shortcuts-ignore className="z-[1000] w-max max-w-[calc(100vw_-_16px)] rounded-xl border p-2 shadow-lg" style={{ background: theme.toolbar.panel, borderColor: theme.toolbar.border, color: theme.node.text }}>
                        <UserStatusActions variant="canvas" canvasScope={canvasScope} wrap onActionClick={(id) => { if (id === "builtin:agent") setMoreOpen(false); }} />
                    </PopoverContent>
                </Popover>
            </div>
        </div>
    </div>;
}
