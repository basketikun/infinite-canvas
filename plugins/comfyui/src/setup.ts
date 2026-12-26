import type { PluginContext } from "@infinite-canvas/plugin-sdk";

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

export function track(key: string, controller: AbortController) {
    tasks.set(key, controller);
    for (const notify of listeners) notify();
    return () => {
        if (tasks.get(key) !== controller) return;
        tasks.delete(key);
        for (const notify of listeners) notify();
    };
}
