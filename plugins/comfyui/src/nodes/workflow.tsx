import { useId, useMemo, useRef, useState, useSyncExternalStore, type ChangeEvent, type ReactNode } from "react";
import { FileCode, LoaderCircle, Play, Square, Upload, Workflow as WorkflowIcon, X } from "lucide-react";
import type { CanvasDocumentOp, CanvasNodeContentProps, CanvasNodeContext, CanvasNodeDefinition, CanvasNodePanelProps, PluginCanvas, ReadonlyCanvasNode } from "@infinite-canvas/plugin-sdk";
import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { Input } from "@infinite-canvas/plugin-sdk/ui/input";
import { Label } from "@infinite-canvas/plugin-sdk/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@infinite-canvas/plugin-sdk/ui/select";
import { Switch } from "@infinite-canvas/plugin-sdk/ui/switch";
import { Textarea } from "@infinite-canvas/plugin-sdk/ui/textarea";
import { plugin, subscribe as subscribeTasks, taskFor, track } from "../setup";
import { fields, parseWorkflow, runWorkflow } from "../workflow";

const MANUAL = "__manual__";
const CONNECT_ERROR = "无法连接本机 ComfyUI（127.0.0.1:8188）。请确认服务已启动；如涉及跨域，请让 ComfyUI 允许当前站点来源。";

type Field = ReturnType<typeof fields>[number];
type TextMap = Record<string, string>;
type StoredImage = Awaited<ReturnType<CanvasNodeContext["images"]["store"]>>;
type Rect = { x: number; y: number; width: number; height: number };
type TextOption = { id: string; label: string };

function readString(value: unknown) {
    return typeof value === "string" ? value : "";
}

function readTextMap(value: unknown): TextMap {
    if (!value || typeof value !== "object" || Array.isArray(value)) return {};
    const result: TextMap = {};
    for (const [key, item] of Object.entries(value)) if (typeof item === "string") result[key] = item;
    return result;
}

function parseErrorText(cause: unknown) {
    if (cause instanceof SyntaxError) return "JSON 格式有误，请从 ComfyUI 导出 API 格式的工作流。";
    return cause instanceof Error && cause.message ? cause.message : "请从 ComfyUI 导出 API 格式的工作流 JSON。";
}

function runErrorText(cause: unknown) {
    const message = cause instanceof Error ? cause.message.trim() : "";
    if (!message || cause instanceof TypeError || /failed to fetch|fetch failed|networkerror|load failed|econnrefused|err_connection/i.test(message)) return CONNECT_ERROR;
    if (cause instanceof SyntaxError) return "ComfyUI 返回了无法识别的响应，请确认本机服务运行正常。";
    return message;
}

// 手动运行按最新的上游内容、参数覆盖与绑定计算，不使用面板打开时的旧快照。
function resolveValues(list: Field[], overrides: TextMap, bindings: TextMap, nodes: ReturnType<CanvasNodeContext["getNodes"]>): TextMap {
    const values: TextMap = {};
    for (const field of list) {
        const binding = bindings[field.id];
        if (binding) {
            const node = nodes.find(item => item.id === binding && item.type === "text");
            if (!node) throw new Error(`字段「${field.label}」绑定的文本节点已断开或删除，请重新连接或选择。`);
            values[field.id] = node.metadata?.content ?? "";
        } else {
            values[field.id] = Object.hasOwn(overrides, field.id) ? overrides[field.id] : String(field.value);
        }
    }
    return values;
}

function fitImageSize(width: number, height: number) {
    const w = width > 0 ? width : 340;
    const h = height > 0 ? height : 240;
    const scale = Math.min(1, 640 / w, 640 / h);
    return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) };
}

function nextPosition(nodes: Rect[], x: number, y: number, width: number, height: number) {
    const gap = 24;
    let top = y;
    for (let tries = 0; tries < 100; tries++) {
        const hit = nodes.find(node => x < node.x + node.width + gap && x + width + gap > node.x && top < node.y + node.height + gap && top + height + gap > node.y);
        if (!hit) break;
        top = hit.y + hit.height + gap;
    }
    return { x, y: top };
}

async function addImageNodes(canvas: PluginCanvas, nodeId: string, images: StoredImage[], signal: AbortSignal) {
    const snapshot = canvas.getSnapshot();
    const origin = snapshot.nodes.find(node => node.id === nodeId && node.type === "comfyui:workflow");
    if (!origin) return;
    const occupied: Rect[] = snapshot.nodes.map(node => ({ x: node.position.x, y: node.position.y, width: node.width, height: node.height }));
    const ids: string[] = [];
    const ops: CanvasDocumentOp[] = images.map((image, index) => {
        const id = `image-${crypto.randomUUID()}`;
        ids.push(id);
        const size = fitImageSize(image.width, image.height);
        const position = nextPosition(occupied, origin.position.x + origin.width + 96, origin.position.y, size.width, size.height);
        occupied.push({ ...position, ...size });
        return {
            type: "add_node",
            node: {
                id,
                type: "image",
                title: images.length > 1 ? `ComfyUI 结果 ${index + 1}` : "ComfyUI 结果",
                position,
                ...size,
                metadata: {
                    content: image.url,
                    storageKey: image.storageKey,
                    status: "success",
                    naturalWidth: image.width,
                    naturalHeight: image.height,
                    bytes: image.bytes,
                    mimeType: image.mimeType,
                },
            },
        };
    });
    await canvas.transact(ops, { signal, selection: { nodeIds: ids, connectionId: null } });
}

type FieldRowProps = {
    ctx: CanvasNodeContext;
    field: Field;
    running: boolean;
    override: string | undefined;
    binding: string | undefined;
    upstreamOptions: TextOption[];
    boundNode: ReadonlyCanvasNode | undefined;
    boundValid: boolean;
    boundDisconnected: boolean;
    boundContent: string;
    onOverride: (value: string) => void;
    onBinding: (value: string) => void;
};

function FieldRow({ ctx, field, running, override, binding, upstreamOptions, boundNode, boundValid, boundDisconnected, boundContent, onOverride, onBinding }: FieldRowProps) {
    const inputId = `${useId()}-input`;
    const options = binding && !upstreamOptions.some(option => option.id === binding)
        ? [...upstreamOptions, { id: binding, label: boundValid ? `${boundNode?.title || "未命名文本"}（已断开）` : "已失效" }]
        : upstreamOptions;
    const value = override ?? String(field.value);
    const checked = override === undefined ? field.value === true : override === "true";
    let editor: ReactNode;
    if (binding) {
        editor = boundValid ? <>
            <Textarea id={inputId} readOnly rows={2} value={boundContent} placeholder="上游文本节点当前为空" aria-label={`${field.label} 的上游内容`} className="min-h-9 resize-none opacity-70" />
            <p className="text-xs" style={{ color: ctx.theme.node.muted }}>
                {boundDisconnected ? "绑定的节点已断开，请重新连接或选择。" : "运行时读取该上游文本节点的最新内容。"}
            </p>
        </> : <p role="alert" className="text-xs text-destructive">绑定的上游文本节点已不存在，请重新选择或改为手动填写。</p>;
    } else if (typeof field.value === "boolean") {
        editor = <div className="flex h-8 items-center gap-2">
            <Switch id={inputId} checked={checked} disabled={running} aria-label={field.label} onCheckedChange={next => onOverride(next ? "true" : "false")} />
            <span className="text-xs" style={{ color: ctx.theme.node.muted }}>{checked ? "true" : "false"}</span>
        </div>;
    } else if (typeof field.value === "number") {
        editor = <Input id={inputId} type="number" step="any" value={value} placeholder={String(field.value)} disabled={running} onChange={event => onOverride(event.target.value)} />;
    } else {
        editor = <Textarea id={inputId} rows={2} value={value} placeholder={String(field.value)} disabled={running} className="min-h-9 resize-y" onChange={event => onOverride(event.target.value)} />;
    }
    return <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-3">
            <Label htmlFor={inputId} className="min-w-0 flex-1 font-normal" title={field.label}>
                <span className="min-w-0 truncate">{field.label}</span>
            </Label>
            <Select value={binding ?? MANUAL} onValueChange={onBinding} disabled={running}>
                <SelectTrigger size="sm" className="w-48 shrink-0" aria-label={`${field.label} 输入来源`} title={binding}>
                    <SelectValue placeholder="手动填写" />
                </SelectTrigger>
                <SelectContent className="max-w-[min(460px,80vw)]">
                    <SelectItem value={MANUAL}>手动填写</SelectItem>
                    {options.map(option => <SelectItem key={option.id} value={option.id}>{option.label}</SelectItem>)}
                </SelectContent>
            </Select>
        </div>
        {editor}
    </div>;
}

function WorkflowPanel({ ctx, onClose }: CanvasNodePanelProps) {
    const snapshot = useSyncExternalStore(ctx.subscribe, ctx.getSnapshot);
    const node = useMemo(() => snapshot.nodes.find(item => item.id === ctx.node.id) ?? ctx.node, [snapshot.nodes, ctx.node]);
    const workflowText = readString(node.metadata?.workflowText);
    const overrides = useMemo(() => readTextMap(node.metadata?.overrides), [node.metadata?.overrides]);
    const bindings = useMemo(() => readTextMap(node.metadata?.bindings), [node.metadata?.bindings]);
    const taskKey = JSON.stringify([ctx.scope.projectId, ctx.node.id]);
    const running = useSyncExternalStore(subscribeTasks, () => Boolean(taskFor(taskKey)));
    const [importing, setImporting] = useState(false);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");
    const fileRef = useRef<HTMLInputElement>(null);

    const parsed = useMemo(() => {
        if (!workflowText.trim()) return { list: [] as Field[], error: "" };
        try {
            return { list: fields(parseWorkflow(workflowText)), error: "" };
        } catch (cause) {
            return { list: [] as Field[], error: parseErrorText(cause) };
        }
    }, [workflowText]);

    const nodeById = useMemo(() => new Map(snapshot.nodes.map(node => [node.id, node] as const)), [snapshot.nodes]);
    const upstreamOptions = useMemo<TextOption[]>(() => {
        const ids = new Set(snapshot.connections.filter(edge => edge.toNodeId === ctx.node.id).map(edge => edge.fromNodeId));
        const upstream = snapshot.nodes.filter(node => ids.has(node.id) && node.type === "text");
        const counts = new Map<string, number>();
        for (const node of upstream) {
            const title = node.title || "未命名文本";
            counts.set(title, (counts.get(title) ?? 0) + 1);
        }
        return upstream.map(node => {
            const title = node.title || "未命名文本";
            return { id: node.id, label: (counts.get(title) ?? 1) > 1 ? `${title}（${node.id}）` : title };
        });
    }, [snapshot.nodes, snapshot.connections, ctx.node.id]);

    const save = (patch: { workflowText?: string; overrides?: TextMap; bindings?: TextMap }) => {
        void ctx.updateMetadata(patch).catch((cause) => {
            if (ctx.scope.signal.aborted) return;
            console.error("[comfyui] save metadata", cause);
            setError("参数保存失败，请重试。");
        });
    };

    async function importFile(event: ChangeEvent<HTMLInputElement>) {
        const file = event.target.files?.[0];
        event.target.value = "";
        if (!file || taskFor(taskKey) || importing) return;
        setImporting(true);
        setError("");
        setNotice("");
        try {
            const text = await file.text();
            if (ctx.scope.signal.aborted) return;
            try {
                fields(parseWorkflow(text));
            } catch (cause) {
                setError(parseErrorText(cause));
                return;
            }
            try {
                await ctx.updateMetadata({ workflowText: text, overrides: {}, bindings: {} });
                if (!ctx.scope.signal.aborted) setNotice("已导入工作流。");
            } catch (cause) {
                if (!ctx.scope.signal.aborted) {
                    console.error("[comfyui] save workflow", cause);
                    setError("工作流保存失败，请重试。");
                }
            }
        } catch (cause) {
            if (!ctx.scope.signal.aborted) {
                console.error("[comfyui] read file", cause);
                setError("读取文件失败，请重新选择。");
            }
        } finally {
            if (!ctx.scope.signal.aborted) setImporting(false);
        }
    }

    function changeOverride(fieldId: string, value: string) {
        const next = { ...overrides, [fieldId]: value };
        setError("");
        setNotice("");
        save({ overrides: next });
    }

    function changeBinding(fieldId: string, value: string) {
        const next = { ...bindings };
        if (value === MANUAL) delete next[fieldId];
        else next[fieldId] = value;
        setError("");
        setNotice("");
        save({ bindings: next });
    }

    async function run() {
        if (taskFor(taskKey) || ctx.scope.signal.aborted) return;
        setError("");
        setNotice("");
        const canvas = plugin.canvas();
        const latest = canvas.getSnapshot().nodes.find(item => item.id === ctx.node.id && item.type === ctx.node.type);
        if (!latest || canvas.projectId !== ctx.scope.projectId) return;
        let workflow: ReturnType<typeof parseWorkflow>;
        let list: Field[];
        try {
            workflow = parseWorkflow(readString(latest.metadata?.workflowText));
            list = fields(workflow);
        } catch (cause) {
            setError(parseErrorText(cause));
            return;
        }
        let values: TextMap;
        try {
            values = resolveValues(list, readTextMap(latest.metadata?.overrides), readTextMap(latest.metadata?.bindings), ctx.getUpstream());
        } catch (cause) {
            setError(runErrorText(cause));
            return;
        }
        const controller = new AbortController();
        const signal = AbortSignal.any([controller.signal, canvas.signal]);
        const release = track(canvas, ctx.node.id, controller);
        try {
            const blobs = await runWorkflow(workflow, values, signal);
            signal.throwIfAborted();
            const stored: StoredImage[] = [];
            for (const blob of blobs) {
                signal.throwIfAborted();
                stored.push(await plugin.images.store(blob, signal));
            }
            signal.throwIfAborted();
            await addImageNodes(canvas, ctx.node.id, stored, signal);
            if (!ctx.scope.signal.aborted) setNotice(`已添加 ${stored.length} 张图片到画布。`);
        } catch (cause) {
            if (!signal.aborted) {
                console.error("[comfyui] run", cause);
                setError(runErrorText(cause));
            } else if (controller.signal.aborted && !ctx.scope.signal.aborted) {
                setNotice("已停止等待。");
            }
        } finally {
            release();
        }
    }

    const status = error || (running ? "正在等待 ComfyUI 执行…" : notice || (parsed.error ? "工作流无法读取，请重新导入。" : workflowText.trim() ? `共 ${parsed.list.length} 个可调参数` : "请先导入 ComfyUI 导出的 API 格式 JSON"));

    return <div
        data-canvas-no-zoom
        className="rounded-2xl border p-3 shadow-2xl backdrop-blur"
        style={{ background: ctx.theme.toolbar.panel, borderColor: ctx.theme.toolbar.border, color: ctx.theme.node.text }}
        onMouseDown={event => event.stopPropagation()}
        onPointerDown={event => event.stopPropagation()}
        onWheel={event => event.stopPropagation()}
    >
        <input ref={fileRef} type="file" accept=".json,application/json" className="hidden" onChange={event => void importFile(event)} />
        <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
                <WorkflowIcon size={16} aria-hidden style={{ color: ctx.theme.node.muted }} />
                <span className="shrink-0 text-sm font-medium">ComfyUI 工作流</span>
                <span className="truncate text-xs" style={{ color: ctx.theme.node.muted }}>本机 127.0.0.1:8188</span>
            </div>
            <div className="flex shrink-0 items-center gap-1">
                <Button type="button" variant="ghost" size="sm" disabled={running || importing} title="导入会替换当前工作流并清空参数覆盖与绑定" onClick={() => fileRef.current?.click()}>
                    {importing ? <LoaderCircle className="size-3.5 animate-spin" aria-hidden /> : <Upload className="size-3.5" aria-hidden />}
                    导入 API JSON
                </Button>
                <Button type="button" variant="ghost" size="icon-sm" aria-label="关闭" onClick={onClose}>
                    <X className="size-4" aria-hidden />
                </Button>
            </div>
        </div>
        {!workflowText.trim() ? <div className="mt-3 flex flex-col items-center gap-2 rounded-xl border border-dashed px-4 py-6 text-center" style={{ borderColor: ctx.theme.node.stroke, color: ctx.theme.node.muted }}>
            <FileCode size={24} aria-hidden />
            <p className="text-sm">导入 ComfyUI 导出的 API 格式 JSON，然后填写参数或绑定上游文本节点运行。</p>
        </div> : parsed.error ? <p role="alert" className="mt-3 text-sm text-destructive">{parsed.error}</p> : parsed.list.length ? <div className="mt-3 max-h-[min(52vh,460px)] space-y-3 overflow-y-auto pr-1">
            {parsed.list.map(field => {
                const binding = bindings[field.id];
                const boundNode = binding ? nodeById.get(binding) : undefined;
                const boundValid = Boolean(boundNode && boundNode.type === "text");
                return <FieldRow
                    key={field.id}
                    ctx={ctx}
                    field={field}
                    running={running}
                    override={overrides[field.id]}
                    binding={binding}
                    upstreamOptions={upstreamOptions}
                    boundNode={boundNode}
                    boundValid={boundValid}
                    boundDisconnected={boundValid && !upstreamOptions.some(option => option.id === binding)}
                    boundContent={boundValid ? (boundNode?.metadata?.content ?? "") : ""}
                    onOverride={value => changeOverride(field.id, value)}
                    onBinding={value => changeBinding(field.id, value)}
                />;
            })}
        </div> : <p className="mt-3 text-sm" style={{ color: ctx.theme.node.muted }}>此工作流没有可调参数，可直接运行。</p>}
        <div className="mt-3 flex items-center justify-between gap-3">
            <span role={error ? "alert" : "status"} className={`min-w-0 flex-1 break-words text-xs ${error ? "text-destructive" : ""}`} style={error ? undefined : { color: ctx.theme.node.muted }}>
                {running && <LoaderCircle className="mr-1 inline size-3.5 animate-spin" aria-hidden />}
                {status}
            </span>
            <Button type="button" variant="ghost" size="sm" className="shrink-0" disabled={!running && (!workflowText.trim() || importing || Boolean(parsed.error))} aria-label={running ? "停止等待" : "运行工作流"} onClick={() => running ? taskFor(taskKey)?.abort() : void run()}>
                {running ? <Square className="size-3.5" aria-hidden /> : <Play className="size-3.5" aria-hidden />}
                {running ? "停止等待" : "运行"}
            </Button>
        </div>
    </div>;
}

function WorkflowContent({ ctx }: CanvasNodeContentProps) {
    const key = JSON.stringify([ctx.scope.projectId, ctx.node.id]);
    const running = useSyncExternalStore(subscribeTasks, () => Boolean(taskFor(key)));
    const imported = Boolean(readString(ctx.node.metadata?.workflowText).trim());
    const bound = Object.keys(readTextMap(ctx.node.metadata?.bindings)).length;
    return <div className="flex h-full w-full flex-col items-center justify-center gap-2 px-4 text-center" style={{ color: ctx.theme.node.text }}>
        <WorkflowIcon size={26} aria-hidden style={{ color: ctx.theme.node.muted }} />
        <p className="text-sm font-medium">{running ? "ComfyUI 运行中" : "ComfyUI 工作流"}</p>
        <p className="text-xs" style={{ color: ctx.theme.node.muted }}>
            {imported ? `已导入工作流${bound ? ` · ${bound} 个字段取自上游` : ""} · 点击配置并运行` : "点击导入 API JSON"}
        </p>
    </div>;
}

export const workflow: CanvasNodeDefinition = {
    type: "comfyui:workflow",
    title: "ComfyUI 工作流",
    icon: <WorkflowIcon size={16} />,
    description: "导入 ComfyUI API JSON，在本机运行并输出图片",
    defaultSize: { width: 300, height: 170 },
    defaultMetadata: { workflowText: "", overrides: {}, bindings: {} },
    autoOpenPanel: true,
    Content: WorkflowContent,
    Panel: WorkflowPanel,
};
