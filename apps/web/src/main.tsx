import { bootstrapSub2ApiSession } from "@infinite-canvas/workbench/tokenhub/session";

// 先校验 Tokenhub 登录并设置用户存储范围，再动态加载工作台，确保各存储模块读取到当前用户的库名。
void bootstrapSub2ApiSession().then(async (ok) => {
    if (!ok) return;
    const { startBrowser } = await import("@infinite-canvas/workbench/startup/browser");
    await startBrowser();
    await import("./bootstrap");
}).catch((error) => {
    console.error("[web] startup failed", error);
    const root = document.getElementById("root")!;
    root.textContent = "暂时无法打开画布。请确认浏览器允许保存网站数据，然后重试。";
    const button = document.createElement("button");
    button.textContent = "重试";
    button.onclick = () => location.reload();
    root.append(button);
});
