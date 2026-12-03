// 通知只用于唤醒读取，结果始终以验证过目标的任务快照为准。
type Listener = (taskId?: string) => void;
const listeners = new Set<Listener>();

export function notifyLocalTasks(taskId?: string) {
    for (const listener of listeners) listener(taskId);
}

export function subscribeLocalTasks(listener: Listener) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}
