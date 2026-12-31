import type { CanvasDocumentOp, NodeResourceContribution } from "@infinite-canvas/plugin-sdk";

export type Rect = { x: number; y: number; width: number; height: number };

export type StoredImage = { url: string; storageKey?: string; width: number; height: number; bytes: number; mimeType: string };

/** 保存在工作流节点 metadata.outputs 中的最近一次运行结果，结构对齐内置图片节点。 */
export type WorkflowOutput = {
    id: string;
    content: string;
    storageKey?: string;
    naturalWidth: number;
    naturalHeight: number;
    bytes: number;
    mimeType: string;
};

type ResultImageNode = Extract<CanvasDocumentOp, { type: "add_node" }>["node"];

function record(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === "object" && !Array.isArray(value);
}

export function fitImageSize(width: number, height: number) {
    const w = width > 0 ? width : 340;
    const h = height > 0 ? height : 240;
    const scale = Math.min(1, 640 / w, 640 / h);
    return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) };
}

export function nextPosition(occupied: Rect[], x: number, y: number, width: number, height: number) {
    const gap = 24;
    let top = y;
    for (let tries = 0; tries < 100; tries++) {
        const hit = occupied.find(node => x < node.x + node.width + gap && x + width + gap > node.x && top < node.y + node.height + gap && top + height + gap > node.y);
        if (!hit) break;
        top = hit.y + hit.height + gap;
    }
    return { x, y: top };
}

function fallbackId() {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function createImageId() {
    const uuid = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function" ? crypto.randomUUID() : fallbackId();
    return `image-${uuid}`;
}

export function readWorkflowOutputs(metadata: unknown): WorkflowOutput[] {
    if (!record(metadata) || !Array.isArray(metadata.outputs)) return [];
    return metadata.outputs.flatMap(item => {
        if (!record(item) || typeof item.id !== "string") return [];
        const content = typeof item.content === "string" ? item.content : "";
        const storageKey = typeof item.storageKey === "string" ? item.storageKey : undefined;
        if (!content && !storageKey) return [];
        return [{
            id: item.id,
            content,
            storageKey,
            naturalWidth: typeof item.naturalWidth === "number" && item.naturalWidth > 0 ? item.naturalWidth : 0,
            naturalHeight: typeof item.naturalHeight === "number" && item.naturalHeight > 0 ? item.naturalHeight : 0,
            bytes: typeof item.bytes === "number" && item.bytes >= 0 ? item.bytes : 0,
            mimeType: typeof item.mimeType === "string" ? item.mimeType : "",
        }];
    });
}

export function buildResultImageNodes(images: StoredImage[], origin: Rect, occupied: Rect[], makeId: () => string = createImageId) {
    const nodes: ResultImageNode[] = [];
    const outputs: WorkflowOutput[] = [];
    for (const [index, image] of images.entries()) {
        const id = makeId();
        const size = fitImageSize(image.width, image.height);
        const position = nextPosition(occupied, origin.x + origin.width + 96, origin.y, size.width, size.height);
        occupied.push({ ...position, ...size });
        nodes.push({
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
        });
        outputs.push({
            id,
            content: image.url,
            storageKey: image.storageKey,
            naturalWidth: image.width,
            naturalHeight: image.height,
            bytes: image.bytes,
            mimeType: image.mimeType,
        });
    }
    return { nodes, outputs };
}

export function resolveWorkflowOutputResource(node: { readonly type: string; readonly metadata?: unknown }, slotId?: string) {
    if (node.type !== "comfyui:workflow") return null;
    const outputs = readWorkflowOutputs(node.metadata);
    const output = slotId === undefined ? outputs[0] : outputs.find(item => item.id === slotId);
    if (!output) return null;
    return {
        kind: "image" as const,
        ...(output.storageKey ? { storageKey: output.storageKey } : {}),
        ...(output.content ? { url: output.content } : {}),
    };
}

export const workflowOutputResource: NodeResourceContribution = {
    resolve: (node, slotId) => resolveWorkflowOutputResource(node, slotId),
};
