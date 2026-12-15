import { app, BrowserWindow, dialog, shell } from "electron";
import { fork } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

let host;
let window;
let stopping = false;
let startupError;

app.on("window-all-closed", () => app.quit());
app.on("will-quit", (event) => {
    if (!host) return;
    event.preventDefault();
    stopping = true;
    if (host.connected) host.disconnect();
});

function openWorkbench(origin) {
    window = new BrowserWindow({
        title: "无限画布", width: 1280, height: 840, show: false,
        webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
    });
    const contents = window.webContents;
    const local = (url) => URL.canParse(url) && new URL(url).origin === origin;
    for (const event of ["will-navigate", "will-redirect"]) contents.on(event, (details) => { if (details.isMainFrame && !local(details.url)) details.preventDefault(); });
    contents.setWindowOpenHandler(({ url }) => {
        if (URL.canParse(url) && ["https:", "http:"].includes(new URL(url).protocol) && !local(url)) {
            void shell.openExternal(url).catch(() => dialog.showErrorBox("无法打开链接", "请在浏览器中打开此链接。"));
        }
        return { action: "deny" };
    });
    contents.session.setPermissionRequestHandler((sender, permission, callback, details) => {
        callback(sender === contents && details.isMainFrame && local(details.requestingUrl) && window.isFocused() && ["clipboard-read", "clipboard-sanitized-write", "fullscreen"].includes(permission));
    });
    contents.on("will-prevent-unload", (event) => {
        const choice = dialog.showMessageBoxSync(window, {
            type: "warning", message: "工作台还有修改尚未保存。", detail: "可以返回工作台等待保存，或放弃未保存的修改。",
            buttons: ["返回工作台", "放弃修改并离开"], defaultId: 0, cancelId: 0,
        });
        if (choice === 1) event.preventDefault();
    });
    window.once("ready-to-show", () => window.show());
    window.once("closed", () => { window = undefined; });
    return window.loadURL(origin);
}

// ── BizyAir 首次启动引导：检测工作区 channels.json 无 key 时弹键入窗，写入 Official/Economy/Self-hosted 三分组 ──
function bizyairNeedKey(dataDirectory) {
    const file = join(dataDirectory, "private", "channels", "channels.json");
    if (!existsSync(file)) return { file, doc: null };
    try {
        const doc = JSON.parse(readFileSync(file, "utf8"));
        const ch = (doc?.value || []).find((c) => /bizyair\.ai/.test(c.baseUrl || ""));
        if (ch && (ch.groups || []).some((g) => g.apiKey)) return { file, doc, skip: true };
        return { file, doc };
    } catch { return { file, doc: null }; }
}

function writeKey(dataDirectory, key) {
    const { file, doc, skip } = bizyairNeedKey(dataDirectory);
    if (skip || !key) return false;
    const old = (doc?.value || []).find((c) => /bizyair\.ai/.test(c.baseUrl || ""));
    const value = [
        ...(doc?.value || []).filter((c) => !/bizyair\.ai/.test(c.baseUrl || "")),
        {
            id: old?.id || "bizyair-default", name: "BizyAir", baseUrl: "https://api.bizyair.ai",
            groups: [
                { id: old?.groups?.[0]?.id || "bizyair-official", name: "Official", apiKey: key, models: old?.groups?.[0]?.models || [] },
                { id: old?.groups?.[1]?.id || "bizyair-economy", name: "Economy", apiKey: key, models: old?.groups?.[1]?.models || [] },
                { id: old?.groups?.[2]?.id || "bizyair-selfhosted", name: "Self-hosted", apiKey: key, models: old?.groups?.[2]?.models || [] },
            ],
        },
    ];
    writeFileSync(file, JSON.stringify({ key: "channels", value, updatedAt: new Date().toISOString() }, null, 2), "utf8");
    return true;
}

function promptApiKey() {
    return new Promise((resolve) => {
        const w = new BrowserWindow({ width: 480, height: 232, show: false, resizable: false, minimizable: false, maximizable: false, webPreferences: { sandbox: true, contextIsolation: true } });
        let settled = false;
        const finish = (v) => { if (!settled) { settled = true; try { w.destroy(); } catch {} resolve(v); } };
        w.once("ready-to-show", () => { w.show(); w.focus(); });
        w.on("closed", () => finish(null));
        w.loadURL("data:text/html," + encodeURIComponent(`<html><body style="font:14px -apple-system,system-ui;padding:22px;background:#f7f7f5;margin:0">
<h3 style="margin:0 0 4px">配置 BizyAir API Key</h3>
<p style="color:#667;margin:0 0 12px">获取：bizyair.ai → 右上角头像 → 我的资料 → API 密钥</p>
<input id="k" placeholder="sk-..." autofocus style="width:100%;box-sizing:border-box;padding:10px;border:1px solid #ccc;border-radius:8px;font-size:14px">
<div style="margin-top:14px;text-align:right">
<button id="cancel" style="padding:8px 16px;border:none;background:#e7e7e4;border-radius:8px;margin-right:8px">稍后再说</button>
<button id="ok" style="padding:8px 18px;border:none;background:#111;color:#fff;border-radius:8px">保存</button>
</div>
<script>
const done=(v)=>window.__r(v);
document.getElementById('ok').onclick=()=>done(document.getElementById('k').value.trim()||null);
document.getElementById('cancel').onclick=()=>done(null);
document.addEventListener('keydown',e=>{if(e.key==='Enter')done(document.getElementById('k').value.trim()||null);if(e.key==='Escape')done(null)});
</script></body></html>`));
        w.webContents.once("did-finish-load", () => {
            w.webContents.executeJavaScript("new Promise(r=>{window.__r=v=>r(v)})", true)
                .then((v) => finish(typeof v === "string" && v ? v : null))
                .catch(() => finish(null));
        });
    });
}

async function bizyairOnboard(dataDirectory) {
    try {
        const need = bizyairNeedKey(dataDirectory);
        if (need.skip) return;
        const choice = dialog.showMessageBoxSync(new BrowserWindow({ show: false }), {
            type: "question", title: "配置 BizyAir",
            message: "检测到尚未配置 BizyAir API Key。",
            detail: "BizyAir 已设为默认渠道（Official / Economy / Self-hosted 三分组）。\n现在输入你的 bizyair.ai API Key？也可以稍后在画布设置里填写。",
            buttons: ["稍后再说", "输入 API Key"], defaultId: 1, cancelId: 0,
        });
        if (choice !== 1) return;
        const key = await promptApiKey();
        if (key) writeKey(dataDirectory, key);
    } catch (error) { console.error("[bizyair-onboard]", error); }
}

void app.whenReady().then(() => {
    const { values } = parseArgs({
        args: process.argv.slice(process.defaultApp ? 2 : 1), strict: false, allowPositionals: true,
        options: { "data-dir": { type: "string" }, port: { type: "string" }, "skip-plugins": { type: "boolean" } },
    });
    const args = ["serve"];
    for (const key of ["data-dir", "port"]) if (values[key] !== undefined) args.push(`--${key}`, values[key]);
    if (values["skip-plugins"]) args.push("--skip-plugins");
    const require = createRequire(import.meta.url);
    const cli = app.isPackaged ? join(app.getAppPath(), "cli") : dirname(require.resolve("@basketikun/infinite-canvas/package.json"));
    host = fork(join(cli, app.isPackaged ? "dist/index.js" : "src/dev.ts"), args, {
        execPath: process.execPath,
        execArgv: app.isPackaged ? [] : ["--import", pathToFileURL(createRequire(join(cli, "package.json")).resolve("tsx")).href],
        env: { ...process.env, ELECTRON_RUN_AS_NODE: "1", INFINITE_CANVAS_DESKTOP_HOST: "1" },
        stdio: ["ignore", "inherit", "inherit", "ipc"],
    });
    host.on("message", (message) => {
        if (stopping || !message) return;
        if (message.type === "failed") {
            startupError = {
                WORKSPACE_LOCKED: "这个工作区已被占用。请先退出正在使用它的 CLI 或桌面版，再重新打开。",
                EADDRINUSE: "启动端口已被占用。请先退出正在运行的工作台，或用 --port 选择其他端口。",
                INVALID_PORT: "端口必须是 1 到 65535 之间的整数。",
            }[message.code];
        } else if (!window && message.type === "ready" && /^http:\/\/127\.0\.0\.1:\d+$/.test(message.url)) {
            void (async () => {
                try { await bizyairOnboard(join(app.getPath("home"), ".infinite-canvas", "workspace")); } catch (e) { console.error("[bizyair-onboard]", e); }
                try { await openWorkbench(message.url); } catch { if (!stopping) { dialog.showErrorBox("无法打开无限画布", "工作台页面未能加载，请重新启动。"); app.quit(); } }
            })();
        }
    });
    const hostExited = () => {
        host = undefined;
        if (!stopping) dialog.showErrorBox("本地工作台已停止", startupError ?? "请检查工作区是否可用，然后重新启动。");
        if (stopping || !window) app.quit();
    };
    host.once("exit", hostExited);
    host.on("error", () => {
        startupError = "无法启动本地工作台，请检查应用是否完整。";
        if (!host?.pid) hostExited();
    });
}).catch(() => {
    dialog.showErrorBox("无法启动无限画布", "请检查启动参数和应用文件后重试。");
    app.quit();
});
