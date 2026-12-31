import type { PluginCanvas, PluginContext } from "@infinite-canvas/plugin-sdk";

export let plugin: PluginContext;
const tasks = new Map<string, AbortController>();
const listeners = new Set<() => void>();

export function setup(ctx: PluginContext) {
    plugin = ctx;
    ctx.onDispose(() => {
        for (const task of tasks.values()) task.abort();
        tasks.clear();
        listeners.clear();
    });
}

export function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

export function taskFor(key: string) {
    return tasks.get(key);
}

export function track(canvas: PluginCanvas, nodeId: string, controller: AbortController) {
    const key = JSON.stringify([canvas.projectId, nodeId]);
    const unsubscribe = canvas.subscribe(() => {
        if (!canvas.getNodes().some(node => node.id === nodeId && node.type === "comfyui:workflow")) controller.abort();
    });
    tasks.set(key, controller);
    for (const notify of listeners) notify();
    return () => {
        unsubscribe();
        if (tasks.get(key) !== controller) return;
        tasks.delete(key);
        for (const notify of listeners) notify();
    };
}
