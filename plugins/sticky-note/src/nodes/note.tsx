// 彩色便利贴：整块可拖动、双击编辑、右上角换色。不弹出生成面板。
import { useEffect, useRef, useState } from "react";
import { StickyNote } from "lucide-react";
import type { CanvasNodeContentProps, CanvasNodeContext, CanvasNodeDefinition } from "@infinite-canvas/plugin-sdk";

const PRESET_COLORS = ["#fde68a", "#fca5a5", "#fdba74", "#a7f3d0", "#bfdbfe", "#ddd6fe", "#f9a8d4", "#e7e5e4"];
const DEFAULT_COLOR = PRESET_COLORS[0];

function saveMetadata(ctx: CanvasNodeContext, patch: Record<string, unknown>) {
    void ctx.updateMetadata(patch).catch((error) => {
        if (!ctx.scope.signal.aborted) console.error("[sticky-note] save note", error);
    });
}

function StickyNoteContent({ ctx }: CanvasNodeContentProps) {
    const [editing, setEditing] = useState(Boolean(ctx.node.metadata?.editing));
    const [paletteOpen, setPaletteOpen] = useState(false);
    // 取色时的本地预览色：仅本组件即时重渲染，避免每次都写宿主 store。
    const [draftColor, setDraftColor] = useState<string | null>(null);
    const rootRef = useRef<HTMLDivElement>(null);
    const commitTimerRef = useRef<number | null>(null);

    const committedColor = (ctx.node.metadata?.pluginColor as string | undefined) || DEFAULT_COLOR;
    const color = draftColor ?? committedColor;
    const content = (ctx.node.metadata?.content as string | undefined) || "";

    useEffect(() => {
        setEditing(Boolean(ctx.node.metadata?.editing));
    }, [ctx.node.metadata?.editing]);

    // 点击便利贴外部时退出编辑并收起调色板。使用 capture 阶段的 pointerdown，避免宿主 preventDefault 后点别处退不出。
    useEffect(() => {
        if (!editing && !paletteOpen) return;
        const onDocDown = (event: PointerEvent) => {
            if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
                setEditing(false);
                setPaletteOpen(false);
                saveMetadata(ctx, { editing: false });
            }
        };
        document.addEventListener("pointerdown", onDocDown, true);
        return () => document.removeEventListener("pointerdown", onDocDown, true);
    }, [ctx, editing, paletteOpen]);

    const pickColor = (next: string) => saveMetadata(ctx, { pluginColor: next });

    const previewColor = (next: string) => {
        setDraftColor(next);
        if (commitTimerRef.current) clearTimeout(commitTimerRef.current);
        commitTimerRef.current = window.setTimeout(() => {
            commitTimerRef.current = null;
            pickColor(next);
        }, 150);
    };

    const commitColor = (next: string) => {
        if (commitTimerRef.current) {
            clearTimeout(commitTimerRef.current);
            commitTimerRef.current = null;
        }
        setDraftColor(next);
        pickColor(next);
    };

    useEffect(() => () => {
        if (commitTimerRef.current) clearTimeout(commitTimerRef.current);
    }, []);

    useEffect(() => {
        setDraftColor(null);
    }, [committedColor]);

    const stop = (event: { stopPropagation: () => void }) => event.stopPropagation();
    const startEditing = () => {
        setEditing(true);
        saveMetadata(ctx, { editing: true });
    };
    const stopEditing = () => {
        setEditing(false);
        saveMetadata(ctx, { editing: false });
    };

    return (
        <div
            ref={rootRef}
            data-canvas-no-zoom
            style={{ position: "relative", height: "100%", width: "100%", display: "flex", flexDirection: "column", background: color, borderRadius: 16, padding: 14, boxSizing: "border-box", cursor: editing ? "text" : "move", boxShadow: "inset 0 1px 0 rgba(255,255,255,.45)" }}
            onDoubleClick={(event) => {
                event.stopPropagation();
                startEditing();
            }}
        >
            <div style={{ position: "absolute", top: 8, right: 8, zIndex: 5 }} onMouseDown={stop} onPointerDown={stop} onDoubleClick={stop}>
                <button
                    type="button"
                    title="选择颜色"
                    onClick={() => setPaletteOpen((open) => !open)}
                    style={{ width: 22, height: 22, borderRadius: "50%", border: "2px solid rgba(0,0,0,.25)", background: color, cursor: "pointer", padding: 0, boxShadow: "0 1px 3px rgba(0,0,0,.2)" }}
                />
                {paletteOpen ? (
                    <div style={{ position: "absolute", top: 28, right: 0, display: "grid", gridTemplateColumns: "repeat(4, 20px)", gap: 6, padding: 8, borderRadius: 12, background: "#fff", boxShadow: "0 8px 24px rgba(0,0,0,.18)" }}>
                        {PRESET_COLORS.map((preset) => (
                            <button
                                key={preset}
                                type="button"
                                title={preset}
                                onClick={() => {
                                    commitColor(preset);
                                    setPaletteOpen(false);
                                }}
                                style={{ width: 20, height: 20, borderRadius: "50%", border: preset === color ? "2px solid #1c1917" : "2px solid rgba(0,0,0,.12)", background: preset, cursor: "pointer", padding: 0 }}
                            />
                        ))}
                        <label title="自定义颜色" style={{ position: "relative", width: 20, height: 20, borderRadius: "50%", cursor: "pointer", background: "conic-gradient(red, yellow, lime, aqua, blue, magenta, red)", border: "2px solid rgba(0,0,0,.12)", boxSizing: "border-box" }}>
                            <input type="color" value={color} onChange={(event) => previewColor(event.target.value)} onBlur={(event) => commitColor(event.target.value)} style={{ position: "absolute", inset: 0, opacity: 0, width: "100%", height: "100%", border: "none", padding: 0, cursor: "pointer" }} />
                        </label>
                    </div>
                ) : null}
            </div>
            {editing ? (
                <textarea
                    autoFocus
                    value={content}
                    placeholder="输入便利贴内容…（点击别处或按 Esc 退出编辑）"
                    onChange={(event) => saveMetadata(ctx, { content: event.target.value })}
                    onBlur={stopEditing}
                    onKeyDown={(event) => {
                        if (event.key === "Escape") {
                            event.stopPropagation();
                            stopEditing();
                        }
                    }}
                    onMouseDown={stop}
                    onPointerDown={stop}
                    onWheel={stop}
                    style={{ flex: 1, width: "100%", resize: "none", border: "none", outline: "none", background: "transparent", color: "#1c1917", fontSize: 15, lineHeight: 1.5, fontFamily: "inherit" }}
                />
            ) : (
                <div style={{ flex: 1, whiteSpace: "pre-wrap", overflow: "hidden", color: content ? "#1c1917" : "rgba(28,25,23,.45)", fontSize: 15, lineHeight: 1.5, userSelect: "none", paddingRight: 22 }}>{content || "双击编辑便利贴"}</div>
            )}
        </div>
    );
}

export const note: CanvasNodeDefinition = {
    type: "sticky-note:note",
    title: "便利贴",
    icon: <StickyNote size={16} />,
    description: "彩色便利贴，可换色、双击编辑",
    defaultSize: { width: 240, height: 200 },
    defaultMetadata: { content: "", pluginColor: DEFAULT_COLOR },
    minimapColor: "#f59e0b",
    hidePanel: true,
    appearance: { background: "transparent", border: "none", bottomGradient: false },
    contentOverflow: "visible",
    Content: StickyNoteContent,
    onDoubleClick: (ctx) => {
        saveMetadata(ctx, { editing: true });
        return true;
    },
};
