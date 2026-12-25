import type { ReadonlyCanvasNode } from "@infinite-canvas/plugin-sdk";
import type { CanvasNodeData } from "@infinite-canvas/shared/canvas/schema/canvas";
import type { ModelCallKind, ModelCallRequest, ModelCallUpstream } from "@infinite-canvas/shared/model-calls";
import { ModelExecutionError } from "@infinite-canvas/shared/model-http";
import { PluginError } from "@infinite-canvas/shared/plugins";
import { formatErrorDebugReport } from "@workbench/lib/error-debug";

export type ModelCallDebugContext = {
    kind: ModelCallKind;
    model: string;
    scriptId?: string;
    channelId?: string;
    channelName?: string;
    groupId?: string;
    groupName?: string;
    request?: ModelCallRequest;
    upstream?: ModelCallUpstream[];
    durationMs?: number;
};

export type NodeErrorDebugRecord = {
    timestamp: string;
    recordedAt: number;
    projectId?: string;
    nodeId: string;
    slotId?: string;
    pluginId?: string;
    commandId?: string;
    action?: string;
    input?: unknown;
    displayedError?: string;
    error?: unknown;
    model?: ModelCallDebugContext;
    upstream?: ModelCallUpstream[];
    request?: Record<string, unknown>;
};

export type RecordNodeErrorInput = Omit<NodeErrorDebugRecord, "timestamp" | "recordedAt"> & {
    timestamp?: string;
};

const MAX_RECORDS = 200;
const MERGE_WINDOW_MS = 10_000;

const attachedModelCalls = new WeakMap<object, ModelCallDebugContext>();
const recordedErrorNodes = new WeakMap<object, string>();
const records = new Map<string, NodeErrorDebugRecord>();

function recordKey(projectId: string | undefined, nodeId: string, slotId?: string) {
    return `${projectId ?? ""}\u0000${nodeId}\u0000${slotId ?? ""}`;
}

export function attachErrorDebugContext(error: unknown, context: ModelCallDebugContext) {
    if (error && typeof error === "object") {
        attachedModelCalls.set(error, context);
    }
}

export function extractErrorDebugContext(error: unknown): ModelCallDebugContext | undefined {
    let current: unknown = error;
    const seen = new Set<unknown>();
    for (let depth = 0; depth < 6 && current && typeof current === "object"; depth += 1) {
        if (seen.has(current)) break;
        seen.add(current);
        const found = attachedModelCalls.get(current);
        if (found) return found;
        current = (current as { cause?: unknown }).cause;
    }
    return undefined;
}

function findRecordedErrorNodeId(error: unknown): string | undefined {
    let current: unknown = error;
    const seen = new Set<unknown>();
    for (let depth = 0; depth < 6 && current && typeof current === "object"; depth += 1) {
        if (seen.has(current)) break;
        seen.add(current);
        const nodeId = recordedErrorNodes.get(current);
        if (nodeId) return nodeId;
        current = (current as { cause?: unknown }).cause;
    }
    return undefined;
}

function hasModelErrorSignal(error: unknown, model?: ModelCallDebugContext, upstream?: ModelCallUpstream[]): boolean {
    if (model || upstream?.length) return true;
    let current: unknown = error;
    const seen = new Set<unknown>();
    for (let depth = 0; depth < 6 && current && typeof current === "object"; depth += 1) {
        if (seen.has(current)) break;
        seen.add(current);
        if (current instanceof ModelExecutionError) return true;
        current = (current as { cause?: unknown }).cause;
    }
    return false;
}

function isGenericPluginWrapper(error: unknown, existingError?: unknown): boolean {
    if (!(error instanceof PluginError) || error.code !== "PLUGIN_OPERATION_FAILED") return false;
    return error.cause === undefined || (existingError !== undefined && error.cause === existingError);
}

function setBoundedRecord(key: string, value: NodeErrorDebugRecord) {
    if (records.has(key)) records.delete(key);
    records.set(key, value);
    if (records.size > MAX_RECORDS) {
        const oldest = records.keys().next().value;
        if (oldest !== undefined) records.delete(oldest);
    }
}

export function recordNodeErrorDebug(entry: RecordNodeErrorInput) {
    if (entry.action === "command") {
        const recordedNodeId = findRecordedErrorNodeId(entry.error);
        if (recordedNodeId && recordedNodeId !== entry.nodeId) return;
    } else if (entry.error && typeof entry.error === "object") {
        recordedErrorNodes.set(entry.error, entry.nodeId);
    }

    const now = Date.now();
    const key = recordKey(entry.projectId, entry.nodeId, entry.slotId);
    const existing = records.get(key);
    const extracted = entry.model ?? extractErrorDebugContext(entry.error);
    const incomingUpstream = entry.upstream?.length ? entry.upstream : extracted?.upstream;
    const withinWindow = Boolean(existing && now - existing.recordedAt < MERGE_WINDOW_MS);

    if (
        entry.action === "command" &&
        existing &&
        existing.action &&
        existing.action !== "command" &&
        !hasModelErrorSignal(entry.error, extracted, incomingUpstream)
    ) {
        const sameCommand = !entry.commandId || !existing.commandId || entry.commandId === existing.commandId;
        if (!withinWindow || !sameCommand) return;
    }

    const keepExistingError =
        withinWindow &&
        Boolean(existing?.error) &&
        !isGenericPluginWrapper(existing?.error) &&
        (entry.error === undefined || isGenericPluginWrapper(entry.error, existing?.error));

    const merged: NodeErrorDebugRecord = {
        timestamp: entry.timestamp ?? (keepExistingError && existing ? existing.timestamp : new Date(now).toISOString()),
        recordedAt: now,
        projectId: entry.projectId ?? existing?.projectId,
        nodeId: entry.nodeId,
        slotId: entry.slotId,
        pluginId: entry.pluginId ?? (withinWindow ? existing?.pluginId : undefined),
        commandId: entry.commandId ?? (withinWindow ? existing?.commandId : undefined),
        action: entry.action && entry.action !== "command"
            ? entry.action
            : (withinWindow ? existing?.action : undefined) ?? entry.action,
        input: entry.input ?? (withinWindow ? existing?.input : undefined),
        displayedError: entry.displayedError ?? (withinWindow ? existing?.displayedError : undefined),
        error: keepExistingError ? existing!.error : (entry.error ?? (withinWindow ? existing?.error : undefined)),
        model: extracted ?? (withinWindow ? existing?.model : undefined),
        upstream: incomingUpstream ?? (withinWindow ? existing?.upstream : undefined),
        request: entry.request ?? (withinWindow ? existing?.request : undefined),
    };
    setBoundedRecord(key, merged);
}

export function clearNodeErrorDebug(
    projectId: string | undefined,
    nodeId: string,
    slotId?: string,
    options?: { clearNodeLevel?: boolean },
) {
    if (slotId !== undefined) {
        records.delete(recordKey(projectId, nodeId, slotId));
        if (options?.clearNodeLevel) records.delete(recordKey(projectId, nodeId));
        return;
    }
    const prefix = `${projectId ?? ""}\u0000${nodeId}\u0000`;
    for (const key of [...records.keys()]) {
        if (key.startsWith(prefix)) records.delete(key);
    }
}

export function getNodeErrorDebug(projectId: string | undefined, nodeId: string, slotId?: string): NodeErrorDebugRecord | undefined {
    if (slotId !== undefined) {
        const slotRecord = records.get(recordKey(projectId, nodeId, slotId));
        if (slotRecord) return slotRecord;
    }
    const exact = records.get(recordKey(projectId, nodeId));
    if (exact) return exact;
    if (projectId !== undefined) {
        const unscopedSlot = slotId !== undefined ? records.get(recordKey(undefined, nodeId, slotId)) : undefined;
        if (unscopedSlot) return unscopedSlot;
        const unscoped = records.get(recordKey(undefined, nodeId));
        if (unscoped) return unscoped;
        return undefined;
    }
    // Fallback: match latest record for nodeId across project keys only when caller lacks projectId.
    const suffix = `\u0000${nodeId}\u0000${slotId ?? ""}`;
    let matched: NodeErrorDebugRecord | undefined;
    for (const [key, value] of records.entries()) {
        if (key.endsWith(suffix)) matched = value;
    }
    if (!matched && slotId !== undefined) {
        const nodeSuffix = `\u0000${nodeId}\u0000`;
        for (const [key, value] of records.entries()) {
            if (key.endsWith(nodeSuffix)) matched = value;
        }
    }
    return matched;
}

export function resetNodeErrorDebugStore() {
    records.clear();
}

function summarizeNodeMetadata(node: ReadonlyCanvasNode | CanvasNodeData, slotId?: string): Record<string, unknown> | undefined {
    const meta = node.metadata;
    if (!meta) return undefined;
    const summary: Record<string, unknown> = {};
    if (meta.model) summary.model = meta.model;
    if (meta.generationType) summary.generationType = meta.generationType;
    if (meta.imageEditMode) summary.imageEditMode = meta.imageEditMode;
    if (meta.size) summary.size = meta.size;
    if (meta.quality) summary.quality = meta.quality;
    if (meta.background) summary.background = meta.background;
    if (meta.count) summary.count = meta.count;
    if (meta.seconds) summary.seconds = meta.seconds;
    if (meta.vquality) summary.vquality = meta.vquality;
    if (meta.videoMode) summary.videoMode = meta.videoMode;
    if (meta.audioVoice) summary.audioVoice = meta.audioVoice;
    if (meta.audioFormat) summary.audioFormat = meta.audioFormat;
    if (meta.reasoningEffort) summary.reasoningEffort = meta.reasoningEffort;
    if (meta.references?.length) {
        summary.references = meta.references.map((ref) => ({
            kind: ref.kind,
            ...("storageKey" in ref && ref.storageKey ? { storageKey: ref.storageKey } : {}),
            ...("url" in ref && ref.url ? { url: ref.url } : {}),
        }));
    }
    if (meta.webVideoTask) {
        summary.webVideoTask = {
            id: meta.webVideoTask.id,
            model: meta.webVideoTask.model,
            scriptId: meta.webVideoTask.scriptId,
            paused: meta.webVideoTask.paused,
        };
    }
    if (meta.tasks?.length) {
        summary.tasks = meta.tasks.map((task) => ({
            taskId: task.taskId,
            slotId: task.slotId,
        }));
    }
    if (meta.images?.length) {
        summary.imageSlotCount = meta.images.length;
        if (slotId) {
            const slot = meta.images.find((item) => item.id === slotId);
            if (slot) summary.slot = { id: slot.id, status: slot.status, errorDetails: slot.errorDetails };
        }
    }
    if (meta.texts?.length) {
        summary.textSlotCount = meta.texts.length;
        if (slotId) {
            const slot = meta.texts.find((item) => item.id === slotId);
            if (slot) summary.slot = { id: slot.id, status: slot.status, errorDetails: slot.errorDetails };
        }
    }
    return Object.keys(summary).length ? summary : undefined;
}

export function buildNodeErrorDebugText(
    node: ReadonlyCanvasNode | CanvasNodeData,
    options?: { projectId?: string; slotId?: string },
): string {
    const slotId = options?.slotId;
    const record = getNodeErrorDebug(options?.projectId, node.id, slotId);
    const slotError = slotId
        ? node.metadata?.images?.find((item) => item.id === slotId)?.errorDetails
            ?? node.metadata?.texts?.find((item) => item.id === slotId)?.errorDetails
        : undefined;
    const displayedError = slotError ?? node.metadata?.errorDetails ?? record?.displayedError;
    const appVersion = typeof __APP_VERSION__ !== "undefined" ? __APP_VERSION__ : undefined;

    return formatErrorDebugReport({
        timestamp: record?.timestamp ?? new Date().toISOString(),
        appVersion,
        node: {
            id: node.id,
            type: node.type,
            title: node.title,
            slotId,
            status: node.metadata?.status,
            displayedError,
            prompt: node.metadata?.prompt ?? node.metadata?.composerContent,
            metadata: summarizeNodeMetadata(node, slotId),
        },
        operation: record
            ? {
                  pluginId: record.pluginId,
                  commandId: record.commandId,
                  action: record.action,
                  input: record.input,
              }
            : undefined,
        model: record?.model
            ? {
                  kind: record.model.kind,
                  model: record.model.model,
                  channelId: record.model.channelId,
                  channelName: record.model.channelName,
                  groupId: record.model.groupId,
                  groupName: record.model.groupName,
                  scriptId: record.model.scriptId,
                  durationMs: record.model.durationMs !== undefined ? Math.round(record.model.durationMs) : undefined,
                  request: record.model.request,
              }
            : node.metadata?.model
                ? { model: node.metadata.model }
                : undefined,
        error: record?.error ?? (displayedError ? { message: displayedError } : undefined),
        upstream: record?.upstream,
        extra: record?.request ? { request: record.request } : undefined,
    });
}
