type ModelTaskListener = (taskId: string | null) => void;

const listeners = new Set<ModelTaskListener>();
let unbindWindow: (() => void) | undefined;

function emit(taskId: string | null) {
    for (const listener of [...listeners]) listener(taskId);
}

function bindWindowWakeups() {
    if (unbindWindow || typeof window === "undefined" || typeof document === "undefined") return;
    const wake = () => emit(null);
    const onVisibilityChange = () => {
        if (document.visibilityState === "visible") emit(null);
    };
    const unbind = () => {
        if (unbindWindow !== unbind) return;
        unbindWindow = undefined;
        window.removeEventListener("focus", wake);
        window.removeEventListener("online", wake);
        document.removeEventListener("visibilitychange", onVisibilityChange);
        window.removeEventListener("pagehide", unbind);
    };
    unbindWindow = unbind;
    window.addEventListener("focus", wake);
    window.addEventListener("online", wake);
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pagehide", unbind, { once: true });
}

export function notifyModelTaskChanged(taskId: string | null) {
    emit(taskId);
}

export function subscribeModelTaskChanges(listener: ModelTaskListener) {
    bindWindowWakeups();
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
        if (!listeners.size) unbindWindow?.();
    };
}
