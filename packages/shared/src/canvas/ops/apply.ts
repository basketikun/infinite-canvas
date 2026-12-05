import { z } from "zod";
import { CanvasNodeType, canvasGraphSchema, canvasNodeSchema, connectionSchema, nodeMetadataSchema, type CanvasGraph, type CanvasNodeData, type CanvasNodeMetadata, type CanvasConnection } from "../schema/canvas.js";
import { applyGroupSelection, applyUngroupSelection, collectGroupMemberNodes, getGroupWrapRect, setGroupMembers } from "./groups.js";

export type CanvasDocumentOp =
    | { type: "add_node"; node: CanvasNodeData }
    | { type: "update_node"; id: string; patch?: Partial<Pick<CanvasNodeData, "type" | "title" | "position" | "width" | "height" | "metadata">>; metadata?: CanvasNodeMetadata }
    | { type: "move_nodes"; items: Array<{ id: string; x?: number; y?: number; dx?: number; dy?: number }> }
    | { type: "group_nodes"; ids: string[]; id: string; title: string }
    | { type: "ungroup_nodes"; ids: string[] }
    | { type: "set_group_members"; groupId: string; nodeIds: string[] }
    | { type: "delete_node"; ids: string[] }
    | { type: "delete_connections"; ids: string[]; all?: boolean }
    | { type: "connect_nodes"; connection: CanvasConnection }
    | { type: "replace_graph"; graph: CanvasGraph };

const nodePropertiesSchema = canvasNodeSchema.omit({ metadata: true });
const nodePatchSchema = canvasNodeSchema.pick({ type: true, title: true, position: true, width: true, height: true, metadata: true }).partial();

export const canvasDocumentOpSchema: z.ZodType<CanvasDocumentOp> = z.discriminatedUnion("type", [
    z.object({ type: z.literal("add_node"), node: canvasNodeSchema }).strict(),
    z.object({ type: z.literal("update_node"), id: z.string(), patch: nodePatchSchema.optional(), metadata: nodeMetadataSchema.optional() }).strict(),
    z.object({ type: z.literal("move_nodes"), items: z.array(z.object({ id: z.string(), x: z.number().finite().optional(), y: z.number().finite().optional(), dx: z.number().finite().optional(), dy: z.number().finite().optional() }).strict()) }).strict(),
    z.object({ type: z.literal("group_nodes"), ids: z.array(z.string()), id: z.string(), title: z.string() }).strict(),
    z.object({ type: z.literal("ungroup_nodes"), ids: z.array(z.string()) }).strict(),
    z.object({ type: z.literal("set_group_members"), groupId: z.string(), nodeIds: z.array(z.string()) }).strict(),
    z.object({ type: z.literal("delete_node"), ids: z.array(z.string()) }).strict(),
    z.object({ type: z.literal("delete_connections"), ids: z.array(z.string()), all: z.boolean().optional() }).strict(),
    z.object({ type: z.literal("connect_nodes"), connection: connectionSchema }).strict(),
    z.object({ type: z.literal("replace_graph"), graph: canvasGraphSchema }).strict(),
]);

function hasEdgePair(pairs: Map<string, Set<string>>, fromId: string, toId: string) {
    return pairs.get(fromId)?.has(toId) ?? false;
}

function addEdgePair(pairs: Map<string, Set<string>>, fromId: string, toId: string) {
    let targets = pairs.get(fromId);
    if (!targets) {
        targets = new Set();
        pairs.set(fromId, targets);
    }
    if (targets.has(toId)) return false;
    targets.add(toId);
    return true;
}

/**
 * 只应用文档修改；不生成 ID、不读写存储、不触发 UI 或模型调用。
 * 任意操作失败时输入文档保持原样，调用者不会取得部分结果。
 */
export function applyOps<T extends CanvasGraph>(document: T, ops: CanvasDocumentOp[]): T {
    let nodes = document.nodes;
    let connections = document.connections;
    let nodesOwned = false;
    let connectionsOwned = false;
    let nodeIndex: Map<string, number> | null = null;
    let edgeIds: Set<string> | null = null;
    let edgePairs: Map<string, Set<string>> | null = null;
    let hasDuplicateEdgePair = false;

    const ensureNodeIndex = () => {
        if (!nodeIndex) {
            nodeIndex = new Map();
            for (let i = 0; i < nodes.length; i += 1) {
                nodeIndex.set(nodes[i].id, i);
            }
        }
        return nodeIndex;
    };

    const ensureEdgeIndex = () => {
        if (!edgeIds || !edgePairs) {
            edgeIds = new Set();
            edgePairs = new Map();
            hasDuplicateEdgePair = false;
            for (const edge of connections) {
                edgeIds.add(edge.id);
                if (!addEdgePair(edgePairs, edge.fromNodeId, edge.toNodeId)) hasDuplicateEdgePair = true;
            }
        }
    };

    const cloneNodesIfNeeded = () => {
        if (!nodesOwned) {
            nodes = nodes.slice();
            nodesOwned = true;
        }
    };

    const cloneConnectionsIfNeeded = () => {
        if (!connectionsOwned) {
            connections = connections.slice();
            connectionsOwned = true;
        }
    };

    const resetNodeIndex = () => {
        nodeIndex = null;
    };

    const resetEdgeIndex = () => {
        edgeIds = null;
        edgePairs = null;
        hasDuplicateEdgePair = false;
    };

    for (const op of ops) {
        switch (op.type) {
            case "add_node": {
                const index = ensureNodeIndex();
                if (index.has(op.node.id)) throw new Error("NODE_ID_EXISTS");
                const parsed = canvasNodeSchema.parse(structuredClone(op.node));
                cloneNodesIfNeeded();
                index.set(parsed.id, nodes.length);
                nodes.push(parsed);
                break;
            }
            case "update_node": {
                const index = ensureNodeIndex();
                const pos = index.get(op.id);
                if (pos === undefined) throw new Error("NODE_NOT_FOUND");
                const patch = op.patch && nodePatchSchema.parse(structuredClone(op.patch));
                const metadata = op.metadata && nodeMetadataSchema.parse(structuredClone(op.metadata));
                if (patch?.position && nodes[pos].type === CanvasNodeType.Group) {
                    nodes = moveNodes(nodes, [{ id: op.id, ...patch.position }], index, nodesOwned);
                    nodesOwned = true;
                }
                const node = nodes[pos];
                const changes = { ...patch?.metadata, ...metadata };
                const updated = {
                    ...node,
                    ...patch,
                    metadata: patch?.metadata || metadata
                        ? { ...node.metadata, ...changes, ...(changes.prompt !== undefined && changes.composerContent === undefined ? { composerContent: changes.prompt } : {}) }
                        : node.metadata,
                };
                nodePropertiesSchema.parse(updated);
                cloneNodesIfNeeded();
                nodes[pos] = updated;
                break;
            }
            case "move_nodes": {
                nodes = moveNodes(nodes, op.items, ensureNodeIndex(), nodesOwned);
                nodesOwned = nodes !== document.nodes;
                break;
            }
            case "group_nodes": {
                const index = ensureNodeIndex();
                if (op.ids.some((id) => !index.has(id))) throw new Error("NODE_NOT_FOUND");
                if (index.has(op.id)) throw new Error("NODE_ID_EXISTS");
                const selectedIds = new Set(op.ids);
                const members = collectGroupMemberNodes(selectedIds, nodes);
                if (members.length < 2) throw new Error("GROUP_REQUIRES_MEMBERS");
                const rect = getGroupWrapRect(members);
                const group: CanvasNodeData = { id: op.id, type: CanvasNodeType.Group, title: op.title, position: { x: rect.x, y: rect.y }, width: rect.width, height: rect.height, metadata: {} };
                ({ nodes, connections } = applyGroupSelection(selectedIds, nodes, connections, group)!);
                nodesOwned = true;
                connectionsOwned = true;
                resetNodeIndex();
                resetEdgeIndex();
                break;
            }
            case "ungroup_nodes": {
                const index = ensureNodeIndex();
                if (op.ids.some((id) => !index.has(id))) throw new Error("NODE_NOT_FOUND");
                const result = applyUngroupSelection(new Set(op.ids), nodes, connections);
                if (!result) throw new Error("GROUP_NOT_FOUND");
                ({ nodes, connections } = result);
                nodesOwned = true;
                connectionsOwned = true;
                resetNodeIndex();
                resetEdgeIndex();
                break;
            }
            case "set_group_members": {
                ({ nodes, connections } = setGroupMembers(op.groupId, new Set(op.nodeIds), nodes, connections));
                nodesOwned = true;
                connectionsOwned = true;
                resetNodeIndex();
                resetEdgeIndex();
                break;
            }
            case "delete_node": {
                const index = ensureNodeIndex();
                if (op.ids.some((id) => !index.has(id))) throw new Error("NODE_NOT_FOUND");
                const ids = new Set(op.ids);
                const nextNodes: CanvasNodeData[] = [];
                for (const node of nodes) {
                    if (ids.has(node.id)) continue;
                    nextNodes.push(node.metadata?.groupId && ids.has(node.metadata.groupId) ? { ...node, metadata: { ...node.metadata, groupId: undefined } } : node);
                }
                nodes = nextNodes;
                connections = connections.filter((edge) => !ids.has(edge.fromNodeId) && !ids.has(edge.toNodeId));
                nodesOwned = true;
                connectionsOwned = true;
                resetNodeIndex();
                resetEdgeIndex();
                break;
            }
            case "delete_connections": {
                if (op.all) {
                    connections = [];
                } else {
                    const ids = new Set(op.ids);
                    connections = connections.filter((edge) => !ids.has(edge.id));
                }
                connectionsOwned = true;
                resetEdgeIndex();
                break;
            }
            case "connect_nodes": {
                const edge = op.connection;
                const index = ensureNodeIndex();
                const fromPos = index.get(edge.fromNodeId);
                const toPos = index.get(edge.toNodeId);
                if (fromPos === undefined || toPos === undefined) throw new Error("NODE_NOT_FOUND");
                if (nodes[toPos].type === CanvasNodeType.Group) throw new Error("GROUP_CONNECTION_TARGET");
                ensureEdgeIndex();
                if (!hasEdgePair(edgePairs!, edge.fromNodeId, edge.toNodeId)) {
                    if (edgeIds!.has(edge.id)) throw new Error("CONNECTION_ID_EXISTS");
                    const parsed = connectionSchema.parse(structuredClone(edge));
                    cloneConnectionsIfNeeded();
                    connections.push(parsed);
                    edgeIds!.add(parsed.id);
                    addEdgePair(edgePairs!, parsed.fromNodeId, parsed.toNodeId);
                }
                break;
            }
            case "replace_graph": {
                const previousNodes = new Set(nodes);
                const previousById = new Map(nodes.map((node) => [node.id, node]));
                const previousConnections = new Set(connections);
                nodes = op.graph.nodes.map((node) => {
                    if (previousNodes.has(node)) return node;
                    const previous = previousById.get(node.id);
                    const sameContent = previous !== undefined && previous.metadata === node.metadata;
                    const parsed = canvasNodeSchema.parse(sameContent ? node : structuredClone(node));
                    if (previous?.position === node.position) parsed.position = previous.position;
                    if (sameContent) parsed.metadata = previous.metadata;
                    else if (parsed.metadata && previous?.metadata) {
                        for (const key of Object.keys(parsed.metadata)) {
                            if (node.metadata![key] === previous.metadata[key]) parsed.metadata[key] = previous.metadata[key];
                        }
                    }
                    return parsed;
                });
                connections = op.graph.connections.map((edge) => previousConnections.has(edge) ? edge : connectionSchema.parse(structuredClone(edge)));
                if (nodes.length === document.nodes.length && nodes.every((node, index) => node === document.nodes[index])) nodes = document.nodes;
                if (connections.length === document.connections.length && connections.every((edge, index) => edge === document.connections[index])) connections = document.connections;
                nodesOwned = nodes !== document.nodes;
                connectionsOwned = connections !== document.connections;
                resetNodeIndex();
                resetEdgeIndex();
                break;
            }
        }
    }
    const finalNodeIndex = ensureNodeIndex();
    if (finalNodeIndex.size !== nodes.length) throw new Error("NODE_ID_EXISTS");
    for (const node of nodes) {
        const groupId = node.metadata?.groupId;
        if (groupId === undefined) continue;
        const groupPos = finalNodeIndex.get(groupId);
        if (node.type === CanvasNodeType.Group || groupPos === undefined || nodes[groupPos].type !== CanvasNodeType.Group) {
            throw new Error("GROUP_MEMBER_INVALID");
        }
    }
    ensureEdgeIndex();
    if (edgeIds!.size !== connections.length) throw new Error("CONNECTION_ID_EXISTS");
    for (const edge of connections) {
        const toPos = finalNodeIndex.get(edge.toNodeId);
        if (!finalNodeIndex.has(edge.fromNodeId) || toPos === undefined) throw new Error("NODE_NOT_FOUND");
        if (nodes[toPos].type === CanvasNodeType.Group) throw new Error("GROUP_CONNECTION_TARGET");
    }
    if (hasDuplicateEdgePair) throw new Error("CONNECTION_ID_EXISTS");
    return nodes === document.nodes && connections === document.connections ? document : { ...document, nodes, connections };
}

function moveNodes(
    nodes: CanvasNodeData[],
    items: Extract<CanvasDocumentOp, { type: "move_nodes" }>["items"],
    nodeIndex: Map<string, number>,
    owned: boolean,
) {
    let hasMovedGroup = false;
    const positions = new Map<string, { x: number; y: number }>();
    for (const item of items) {
        const pos = nodeIndex.get(item.id);
        if (pos === undefined) throw new Error("NODE_NOT_FOUND");
        const node = nodes[pos];
        if (node.type === CanvasNodeType.Group) hasMovedGroup = true;
        positions.set(item.id, { x: item.x ?? node.position.x + (item.dx ?? 0), y: item.y ?? node.position.y + (item.dy ?? 0) });
    }
    if (!hasMovedGroup) {
        const next = owned ? nodes : nodes.slice();
        for (const [id, position] of positions) {
            const pos = nodeIndex.get(id)!;
            next[pos] = { ...next[pos], position };
        }
        return next;
    }
    return nodes.map((node) => {
        const position = positions.get(node.id);
        if (position) return { ...node, position };
        const groupPos = node.metadata?.groupId ? nodeIndex.get(node.metadata.groupId) : undefined;
        const group = groupPos === undefined ? undefined : nodes[groupPos];
        const target = group && positions.get(group.id);
        return group?.type === CanvasNodeType.Group && target ? { ...node, position: { x: node.position.x + target.x - group.position.x, y: node.position.y + target.y - group.position.y } } : node;
    });
}
