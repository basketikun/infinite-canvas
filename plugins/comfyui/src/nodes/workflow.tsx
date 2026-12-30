import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type ChangeEvent, type ReactNode } from "react";
import { FileCode, Image as ImageIcon, LoaderCircle, Play, Square, Upload, Workflow as WorkflowIcon, X } from "lucide-react";
import type { CanvasDocumentOp, CanvasNodeContentProps, CanvasNodeContext, CanvasNodeDefinition, CanvasNodePanelProps, PluginCanvas, ReadonlyCanvasNode } from "@infinite-canvas/plugin-sdk";
import { canvasFocusNode } from "@infinite-canvas/plugin-sdk/builtin";
import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { Input } from "@infinite-canvas/plugin-sdk/ui/input";
import { Label } from "@infinite-canvas/plugin-sdk/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@infinite-canvas/plugin-sdk/ui/select";
import { Switch } from "@infinite-canvas/plugin-sdk/ui/switch";
import { Textarea } from "@infinite-canvas/plugin-sdk/ui/textarea";
import { plugin, subscribe as subscribeTasks, taskFor, track } from "../setup";
import { fields, parseErrorText, parseWorkflow, resolveValues, runErrorText, runWorkflow, type Workflow, type WorkflowField } from "../workflow";
import { buildResultImageNodes, readWorkflowOutputs, type StoredImage, type WorkflowOutput } from "../output";

const MANUAL = "__manual__";

type TextMap = Record<string, string>;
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

async function addResultNodes(canvas: PluginCanvas, nodeId: string, images: StoredImage[], signal: AbortSignal) {
    const snapshot = canvas.getSnapshot();
    const origin = snapshot.nodes.find(node => node.id === nodeId && node.type === "comfyui:workflow");
    if (!origin) return [];
    const occupied = snapshot.nodes.map(node => ({ x: node.position.x, y: node.position.y, width: node.width, height: node.height }));
    const originRect = { x: origin.position.x, y: origin.position.y, width: origin.width, height: origin.height };
    const { nodes, outputs } = buildResultImageNodes(images, originRect, occupied);
    const ids = nodes.map(node => node.id);
    const ops: CanvasDocumentOp[] = [
        ...nodes.map(node => ({ type: "add_node" as const, node })),
        { type: "update_node", id: origin.id, metadata: { outputs, lastError: "" } },
    ];
    await canvas.transact(ops, { signal, selection: { nodeIds: ids, connectionId: null } });
    return ids;
}

async function persistRunError(canvas: PluginCanvas, nodeId: string, message: string) {
    try {
        if (!canvas.getNodes().some(node => node.id === nodeId && node.type === "comfyui:workflow")) return;
        await canvas.transact([{ type: "update_node", id: nodeId, metadata: { lastError: message } }], { signal: canvas.signal });
    } catch (cause) {
        if (!canvas.signal.aborted) console.error("[comfyui] save error state", cause);
    }
}

async function focusResult(canvas: PluginCanvas, nodeId: string) {
    try {
        await plugin.commands.execute(canvasFocusNode, { nodeId }, { scope: canvas.scope });
    } catch (cause) {
        const code = cause && typeof cause === "object" && "code" in cause ? cause.code : undefined;
        if (canvas.signal.aborted || ["PLUGIN_INACTIVE", "PLUGIN_SCOPE_CLOSED", "PLUGIN_PROJECT_CHANGED", "PLUGIN_NOT_FOUND"].includes(String(code))) return;
        console.error("[comfyui] focus result", cause);
    }
}

type FieldRowProps = {
    ctx: CanvasNodeContext;
    field: WorkflowField;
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
        editor = <Textarea id={inputId} rows={2} value={value} placeholder={String(field.value)} disabled={running} className="min-h-9 resize-none" style={{ resize: "vertical" }} onChange={event => onOverride(event.target.value)} />;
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
                <SelectContent style={{ maxWidth: "min(460px, 80vw)" }}>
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
    const latestContext = useRef(ctx);
    latestContext.current = ctx;

    // 面板比内置面板高，打开时让宿主按节点和面板实际尺寸定位，避免底部操作区被画布底栏遮住。
    useEffect(() => {
        const controller = new AbortController();
        const frame = requestAnimationFrame(() => {
            const current = latestContext.current;
            void current.commands.execute(canvasFocusNode, { nodeId: current.node.id }, { scope: current.scope, signal: controller.signal }).catch(() => {});
        });
        return () => {
            cancelAnimationFrame(frame);
            controller.abort();
        };
    }, [ctx.node.id]);

    const parsed = useMemo(() => {
        if (!workflowText.trim()) return { list: [] as WorkflowField[], error: "" };
        try {
            return { list: fields(parseWorkflow(workflowText)), error: "" };
        } catch (cause) {
            return { list: [] as WorkflowField[], error: parseErrorText(cause) };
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

    const save = (patch: { workflowText?: string; overrides?: TextMap; bindings?: TextMap; lastError?: string }) => {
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
                await ctx.updateMetadata({ workflowText: text, overrides: {}, bindings: {}, outputs: [], lastError: "" });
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
        save({ overrides: next, lastError: "" });
    }

    function changeBinding(fieldId: string, value: string) {
        const next = { ...bindings };
        if (value === MANUAL) delete next[fieldId];
        else next[fieldId] = value;
        setError("");
        setNotice("");
        save({ bindings: next, lastError: "" });
    }

    async function run() {
        if (taskFor(taskKey) || ctx.scope.signal.aborted) return;
        setError("");
        setNotice("");
        const canvas = plugin.canvas();
        const latest = canvas.getSnapshot().nodes.find(item => item.id === ctx.node.id && item.type === ctx.node.type);
        if (!latest || canvas.projectId !== ctx.scope.projectId) return;
        if (readString(latest.metadata?.lastError)) save({ lastError: "" });
        let workflow: Workflow;
        let list: WorkflowField[];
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
            const ids = await addResultNodes(canvas, ctx.node.id, stored, signal);
            if (ids.length) void focusResult(canvas, ctx.node.id);
            if (!ctx.scope.signal.aborted) setNotice(`已添加 ${stored.length} 张图片到画布。`);
        } catch (cause) {
            if (!signal.aborted) {
                console.error("[comfyui] run", cause);
                const message = runErrorText(cause);
                if (!ctx.scope.signal.aborted) setError(message);
                void persistRunError(canvas, ctx.node.id, message);
            } else if (controller.signal.aborted && !ctx.scope.signal.aborted) {
                setNotice("已停止等待。");
            }
        } finally {
            release();
        }
    }

    const storedError = readString(node.metadata?.lastError);
    const shownError = error || (running ? "" : storedError);
    const status = shownError || (running ? "正在等待 ComfyUI 执行…（每 5 秒查询一次）" : notice || (parsed.error ? "工作流无法读取，请重新导入。" : workflowText.trim() ? `共 ${parsed.list.length} 个可调参数` : "请先导入 ComfyUI 导出的 API 格式 JSON"));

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
        {!workflowText.trim() ? <div className="mt-3 rounded-xl border border-dashed px-4 py-4" style={{ borderColor: ctx.theme.node.stroke, color: ctx.theme.node.muted }}>
            <div className="flex items-center gap-2 text-sm font-medium" style={{ color: ctx.theme.node.text }}>
                <FileCode size={18} aria-hidden />
                <span>如何运行 ComfyUI 工作流</span>
            </div>
            <ol className="text-xs" style={{ listStyle: "decimal", paddingLeft: 18, marginTop: 8, lineHeight: 1.6 }}>
                <li>本机启动 ComfyUI（默认 127.0.0.1:8188），并加上 <code style={{ fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace" }}>--enable-cors-header {typeof location !== "undefined" ? location.origin : "<画布来源>"}</code> 允许当前页面跨域访问。</li>
                <li>在 ComfyUI 里跑通一次，确认有 SaveImage 输出，然后导出「API 格式」JSON（Save (API Format)）。</li>
                <li>点击右上角「导入 API JSON」，调整参数或绑定上游文本节点后点击「运行」。结果会显示在节点里并添加到画布。</li>
            </ol>
        </div> : parsed.error ? <p role="alert" className="mt-3 text-sm text-destructive">{parsed.error}</p> : parsed.list.length ? <div className="mt-3 space-y-3 overflow-y-auto pr-1" style={{ maxHeight: "min(22vh, 240px)" }}>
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
            <span role={shownError ? "alert" : "status"} className={`min-w-0 flex-1 break-words text-xs ${shownError ? "text-destructive" : ""}`} style={shownError ? undefined : { color: ctx.theme.node.muted }}>
                {running && <LoaderCircle className="inline size-3.5 animate-spin" aria-hidden style={{ marginRight: 4 }} />}
                {status}
            </span>
            <Button type="button" variant="ghost" size="sm" className="shrink-0" disabled={!running && (!workflowText.trim() || importing || Boolean(parsed.error))} aria-label={running ? "停止等待" : "运行工作流"} onClick={() => running ? taskFor(taskKey)?.abort() : void run()}>
                {running ? <Square className="size-3.5" aria-hidden /> : <Play className="size-3.5" aria-hidden />}
                {running ? "停止等待" : "运行"}
            </Button>
        </div>
    </div>;
}

function OutputPreview({ ctx, output, count, error }: { ctx: CanvasNodeContext; output: WorkflowOutput; count: number; error: string }) {
    const [src, setSrc] = useState<string>();
    const [failed, setFailed] = useState(false);
    useEffect(() => {
        setSrc(undefined);
        setFailed(false);
        if (!output.storageKey && !output.content) return;
        const controller = new AbortController();
        const signal = AbortSignal.any([ctx.scope.signal, controller.signal]);
        let objectUrl: string | undefined;
        void ctx.images.read(output.storageKey, output.content || undefined, signal).then(blob => {
            if (signal.aborted) return;
            objectUrl = URL.createObjectURL(blob);
            setSrc(objectUrl);
        }).catch(cause => {
            if (signal.aborted) return;
            console.error("[comfyui] preview", cause);
            setFailed(true);
        });
        return () => {
            controller.abort();
            if (objectUrl) URL.revokeObjectURL(objectUrl);
        };
    }, [ctx.images, ctx.scope.signal, output.storageKey, output.content]);
    if (failed) return <div className="flex h-full w-full flex-col items-center justify-center gap-2" style={{ color: ctx.theme.node.muted }}>
        <ImageIcon size={24} aria-hidden />
        <span className="text-xs">结果暂时无法预览</span>
    </div>;
    if (!src) return <div className="flex h-full w-full flex-col items-center justify-center gap-2" style={{ color: ctx.theme.node.muted }}>
        <LoaderCircle className="size-5 animate-spin" aria-hidden />
        <span className="text-xs">正在加载结果…</span>
    </div>;
    return <div style={{ position: "relative", width: "100%", height: "100%" }}>
        <img src={src} alt="ComfyUI 输出预览" draggable={false} style={{ display: "block", width: "100%", height: "100%", objectFit: "contain", pointerEvents: "none" }} />
        {error && <p role="alert" className="text-xs text-destructive" title={error} style={{ position: "absolute", left: 8, right: 8, top: 8, padding: "3px 8px", borderRadius: 8, background: ctx.theme.toolbar.panel, border: `1px solid ${ctx.theme.toolbar.border}`, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", textAlign: "left" }}>{error}</p>}
        {count > 1 && <span className="text-xs" style={{ position: "absolute", right: 8, bottom: 8, padding: "2px 8px", borderRadius: 999, background: ctx.theme.toolbar.panel, border: `1px solid ${ctx.theme.toolbar.border}`, color: ctx.theme.node.text }}>共 {count} 张</span>}
    </div>;
}

function WorkflowContent({ ctx }: CanvasNodeContentProps) {
    const key = JSON.stringify([ctx.scope.projectId, ctx.node.id]);
    const running = useSyncExternalStore(subscribeTasks, () => Boolean(taskFor(key)));
    const imported = Boolean(readString(ctx.node.metadata?.workflowText).trim());
    const bound = Object.keys(readTextMap(ctx.node.metadata?.bindings)).length;
    const outputs = useMemo(() => readWorkflowOutputs(ctx.node.metadata), [ctx.node.metadata]);
    const lastError = readString(ctx.node.metadata?.lastError);
    if (running) return <div className="flex h-full w-full flex-col items-center justify-center gap-2 px-4 text-center" style={{ color: ctx.theme.node.text }}>
        <LoaderCircle className="size-6 animate-spin" aria-hidden style={{ color: ctx.theme.node.activeStroke }} />
        <p className="text-sm font-medium">ComfyUI 运行中</p>
        <p className="text-xs" style={{ color: ctx.theme.node.muted }}>完成后结果会显示在这里并添加到画布</p>
    </div>;
    if (outputs.length) return <div className="h-full w-full overflow-hidden" style={{ color: ctx.theme.node.text }}>
        <OutputPreview ctx={ctx} output={outputs[0]} count={outputs.length} error={lastError} />
    </div>;
    return <div className="flex h-full w-full flex-col items-center justify-center gap-2 px-4 text-center" style={{ color: ctx.theme.node.text }}>
        <WorkflowIcon size={26} aria-hidden style={{ color: ctx.theme.node.muted }} />
        <p className="text-sm font-medium">ComfyUI 工作流</p>
        {lastError
            ? <p role="alert" className="text-xs text-destructive" style={{ maxWidth: 260, overflowWrap: "anywhere" }}>{lastError}</p>
            : <p className="text-xs" style={{ color: ctx.theme.node.muted }}>
                {imported ? `已导入工作流${bound ? ` · ${bound} 个字段取自上游` : ""} · 点击配置并运行` : "点击节点导入 API JSON 后运行"}
            </p>}
    </div>;
}

export const workflow: CanvasNodeDefinition = {
    type: "comfyui:workflow",
    title: "ComfyUI 工作流",
    icon: <WorkflowIcon size={16} />,
    description: "导入 ComfyUI API JSON，在本机运行并输出图片",
    defaultSize: { width: 300, height: 170 },
    defaultMetadata: { workflowText: "", overrides: {}, bindings: {}, outputs: [], lastError: "" },
    autoOpenPanel: true,
    Content: WorkflowContent,
    Panel: WorkflowPanel,
};
