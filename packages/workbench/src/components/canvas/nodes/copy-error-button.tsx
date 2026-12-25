import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import { toast } from "sonner";
import type { ReadonlyCanvasNode } from "@infinite-canvas/plugin-sdk";
import type { CanvasNodeData } from "@infinite-canvas/shared/canvas/schema/canvas";
import { workbenchMessageOptions } from "@workbench/components/ui/sonner";
import { canvasThemes } from "@workbench/lib/canvas-theme";
import { buildNodeErrorDebugText } from "@workbench/lib/canvas/node-error-debug";
import { useThemeStore } from "@workbench/stores/use-theme-store";

async function copyDebugText(text: string): Promise<boolean> {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        try {
            await navigator.clipboard.writeText(text);
            return true;
        } catch {
            // Fall through to execCommand fallback for non-secure or restricted contexts.
        }
    }
    if (typeof document === "undefined") return false;
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.top = "-9999px";
    textarea.style.left = "-9999px";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    try {
        textarea.focus();
        textarea.select();
        return document.execCommand("copy");
    } catch {
        return false;
    } finally {
        document.body.removeChild(textarea);
    }
}

type CopyErrorButtonTheme = {
    toolbar: { panel: string; border: string };
    node: { text: string };
};

type CopyErrorButtonProps = {
    node: ReadonlyCanvasNode | CanvasNodeData;
    projectId?: string;
    slotId?: string;
    variant?: "pill" | "icon" | "inline";
    theme?: CopyErrorButtonTheme;
};

export function CopyErrorButton({ node, projectId, slotId, variant = "pill", theme: passedTheme }: CopyErrorButtonProps) {
    const storeTheme = canvasThemes[useThemeStore((state) => state.theme)];
    const theme = passedTheme ?? storeTheme;
    const [copied, setCopied] = useState(false);
    const timerRef = useRef<number | null>(null);

    useEffect(() => () => {
        if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    }, []);

    const handleCopy = async (event: React.MouseEvent) => {
        event.stopPropagation();
        const text = buildNodeErrorDebugText(node, { projectId, slotId });
        const ok = await copyDebugText(text);
        if (ok) {
            setCopied(true);
            if (timerRef.current !== null) window.clearTimeout(timerRef.current);
            timerRef.current = window.setTimeout(() => setCopied(false), 2000);
            toast.success("错误信息已复制", workbenchMessageOptions.success);
        } else {
            toast.error("复制失败，请手动复制。", workbenchMessageOptions.error);
        }
    };

    const stop = (event: React.SyntheticEvent) => event.stopPropagation();

    if (variant === "icon") {
        return (
            <button
                type="button"
                className="grid size-8 place-items-center rounded-lg border shadow-sm transition hover:scale-[1.02]"
                style={{ background: theme.toolbar.panel, borderColor: theme.toolbar.border, color: theme.node.text }}
                onClick={(event) => void handleCopy(event)}
                onMouseDown={stop}
                onPointerDown={stop}
                aria-label={copied ? "已复制错误信息" : "复制错误信息"}
                title={copied ? "已复制错误信息" : "复制错误信息"}
            >
                {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
            </button>
        );
    }

    if (variant === "inline") {
        return (
            <button
                type="button"
                className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md px-2 text-xs font-medium transition hover:bg-black/5 dark:hover:bg-white/10"
                style={{ color: theme.node.text }}
                onClick={(event) => void handleCopy(event)}
                onMouseDown={stop}
                onPointerDown={stop}
            >
                {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                {copied ? "已复制" : "复制错误信息"}
            </button>
        );
    }

    return (
        <button
            type="button"
            className="inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition hover:scale-[1.02]"
            style={{ background: theme.toolbar.panel, borderColor: theme.toolbar.border, color: theme.node.text }}
            onClick={(event) => void handleCopy(event)}
            onMouseDown={stop}
            onPointerDown={stop}
        >
            {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
            {copied ? "已复制" : "复制错误信息"}
        </button>
    );
}
