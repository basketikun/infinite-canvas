import { Plus, Trash2, X } from "lucide-react";
import { AnimatePresence, LayoutGroup, motion } from "motion/react";
import { useRef, useState } from "react";
import { Dialog } from "radix-ui";
import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@infinite-canvas/plugin-sdk/ui/tooltip";
import { cn } from "@infinite-canvas/plugin-sdk/ui/utils";
import { MOTION_TAB_SPRING } from "@workbench/components/ui/react-bits";
import type { CreateSession } from "@workbench/services/create/logs";

export function CreateHistory({ sessions, activeId, onSelect, onCreate, onDelete, className }: {
    sessions: CreateSession[];
    activeId: string;
    onSelect: (id: string) => void;
    onCreate: () => void;
    onDelete: (id: string) => void;
    className?: string;
}) {
    const [deleteId, setDeleteId] = useState<string | null>(null);
    const [hoveredId, setHoveredId] = useState<string | null>(null);
    const trigger = useRef<HTMLButtonElement | null>(null);
    const target = sessions.find((session) => session.id === deleteId);

    return (
        <TooltipProvider>
            <aside className={cn("flex h-full min-h-0 flex-col bg-foreground/[0.025] px-3 py-4", className)}>
                <div className="flex h-10 items-center justify-between px-2">
                    <h1 className="text-[15px] font-semibold tracking-tight">创作记录</h1>
                    <Tooltip>
                        <TooltipTrigger asChild>
                            <Button variant="ghost" size="icon-sm" aria-label="新建对话" onClick={onCreate}><Plus /></Button>
                        </TooltipTrigger>
                        <TooltipContent>新建对话</TooltipContent>
                    </Tooltip>
                </div>
                <LayoutGroup id="create-history-list">
                    <div className="thin-scrollbar flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto pt-3" onMouseLeave={() => setHoveredId(null)}>
                        {sessions.map((session) => {
                            const active = session.id === activeId;
                            return (
                                <div key={session.id} className="group relative" onMouseEnter={() => setHoveredId(session.id)}>
                                    <button
                                        type="button"
                                        className={cn(
                                            "relative flex h-11 w-full items-center gap-2 rounded-lg px-3 pr-9 text-left text-muted-foreground transition-colors duration-150 hover:text-foreground",
                                            active && "text-foreground",
                                        )}
                                        onClick={() => onSelect(session.id)}
                                    >
                                        <AnimatePresence>
                                            {hoveredId === session.id && !active ? (
                                                <motion.span layoutId="create-history-hover" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ layout: MOTION_TAB_SPRING, opacity: { duration: 0.14 } }} aria-hidden="true" className="pointer-events-none absolute inset-0 rounded-lg bg-foreground/[0.045]" />
                                            ) : null}
                                        </AnimatePresence>
                                        {active ? <motion.span layoutId="create-history-active" transition={MOTION_TAB_SPRING} aria-hidden="true" className="pointer-events-none absolute inset-0 rounded-lg bg-foreground/[0.08]" /> : null}
                                        <span className="relative z-10 min-w-0 flex-1 truncate text-sm font-medium">{session.title || "新对话"}</span>
                                        <span className="relative z-10 text-[11px] tabular-nums text-muted-foreground group-hover:invisible group-focus-within:invisible">{session.count}</span>
                                    </button>
                                    <Button
                                        variant="ghost"
                                        size="icon-xs"
                                        className="absolute right-2 top-1/2 z-10 -translate-y-1/2 opacity-0 transition group-focus-within:opacity-100 group-hover:opacity-100 focus-visible:opacity-100"
                                        aria-label={`删除${session.title || "新对话"}`}
                                        onClick={(event) => {
                                            trigger.current = event.currentTarget;
                                            setDeleteId(session.id);
                                        }}
                                    >
                                        <Trash2 />
                                    </Button>
                                </div>
                            );
                        })}
                    </div>
                </LayoutGroup>
            </aside>
            <Dialog.Root open={Boolean(deleteId)} onOpenChange={(open) => { if (!open) setDeleteId(null); }}>
                <Dialog.Portal>
                    <Dialog.Overlay className="fixed inset-0 z-[1100] bg-black/45 duration-200 ease-out motion-safe:data-[state=open]:animate-in motion-safe:data-[state=open]:fade-in-0 motion-safe:data-[state=closed]:animate-out motion-safe:data-[state=closed]:fade-out-0" />
                    <Dialog.Content
                        className="fixed left-1/2 top-1/2 z-[1100] w-[min(420px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 rounded-xl border bg-popover p-5 text-popover-foreground shadow-xl outline-none duration-200 ease-out motion-safe:data-[state=open]:animate-in motion-safe:data-[state=open]:fade-in-0 motion-safe:data-[state=open]:zoom-in-95 motion-safe:data-[state=closed]:animate-out motion-safe:data-[state=closed]:fade-out-0 motion-safe:data-[state=closed]:zoom-out-95"
                        onCloseAutoFocus={(event) => {
                            event.preventDefault();
                            if (trigger.current?.isConnected) trigger.current.focus({ preventScroll: true });
                        }}
                    >
                        <Dialog.Close aria-label="关闭" className="absolute right-3 top-3 grid size-8 place-items-center rounded text-muted-foreground hover:bg-accent hover:text-accent-foreground"><X className="size-4" /></Dialog.Close>
                        <Dialog.Title className="text-base font-semibold">删除创作记录？</Dialog.Title>
                        <Dialog.Description className="mt-2 text-sm text-muted-foreground">{`“${target?.title || "新对话"}”及其中的全部生成记录将被永久删除，此操作无法撤销。`}</Dialog.Description>
                        <footer className="mt-5 flex justify-end gap-2">
                            <Dialog.Close asChild><Button type="button" variant="outline">取消</Button></Dialog.Close>
                            <Button type="button" variant="destructive" onClick={() => {
                                if (deleteId) onDelete(deleteId);
                                setDeleteId(null);
                            }}>确认删除</Button>
                        </footer>
                    </Dialog.Content>
                </Dialog.Portal>
            </Dialog.Root>
        </TooltipProvider>
    );
}
