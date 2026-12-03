import { create } from "zustand";
import type { ModelTask } from "@infinite-canvas/shared/model-http";
import { formatBytes } from "@workbench/lib/image-utils";

// 临时反馈按本地任务编号隔离，画布事务与历史记录不订阅下载字节。
export const useImageTaskProgress = create((): Record<string, string> => ({}));

export function reportImageTask(task: ModelTask) {
    if (task.action !== "image") return;
    const { download } = task;
    let label = "等待模型返回";
    if (task.status === "completed") label = "已保存，准备显示";
    else if (download) {
        const { phase, receivedBytes, totalBytes } = download;
        label = `${phase === "result" ? "下载结果图片" : "接收模型响应"} · ${formatBytes(receivedBytes) || "0 B"}`;
        if (totalBytes !== undefined && totalBytes > 0 && receivedBytes <= totalBytes) {
            label += ` / ${formatBytes(totalBytes)}（${Math.floor(receivedBytes / totalBytes * 100)}%）`;
        }
    }
    if (useImageTaskProgress.getState()[task.taskId] !== label) useImageTaskProgress.setState({ [task.taskId]: label });
}

export function clearImageTask(taskId: string) {
    const state = useImageTaskProgress.getState();
    if (!(taskId in state)) return;
    const next = { ...state };
    delete next[taskId];
    useImageTaskProgress.setState(next, true);
}
