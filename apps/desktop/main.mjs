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
app.on("activate", () => { if (!window && lastOrigin) void openWorkbench(lastOrigin).catch(() => {}); });
app.on("will-quit", (event) => {
    if (!host) return;
    event.preventDefault();
    const child = host;
    stopping = true;
    if (child.connected) child.disconnect();
    child.kill("SIGTERM");
    setTimeout(() => { try { child.kill("SIGKILL"); } catch {} }, 1500);
});

let lastOrigin;
function openWorkbench(origin) {
    lastOrigin = origin;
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
    const showTimer = setTimeout(() => window.show(), 3500);
    window.once("ready-to-show", () => { clearTimeout(showTimer); window.show(); });
    window.once("closed", () => { clearTimeout(showTimer); window = undefined; });
    return window.loadURL(origin);
}

// ── BizyAir 首次启动引导：任一 BizyAir 渠道分组都未配置 key 时提示用户，配置后不再出现 ──
function bizyairNeedKey(dataDirectory) {
    const file = join(dataDirectory, "private", "channels", "channels.json");
    if (!existsSync(file)) return { file, doc: null };
    try {
        const doc = JSON.parse(readFileSync(file, "utf8"));
        const list = (doc?.value || []).filter((c) => /bizyair\.ai/.test(c.baseUrl || ""));
        if (list.length && list.every((c) => (c.groups || []).some((g) => g.apiKey))) return { file, doc, skip: true };
        return { file, doc };
    } catch { return { file, doc: null }; }
}

// ── BizyAir 模型目录动态刷新：启动后拉官网 modelzoo 内嵌 slug + 存量活体普查，更新三渠道 models ──
// 策略：内置候选池全量 schema 校验（200=存活）+ 官网首页「最近添加」slug 增量入池；
// 新 slug 属 t2i/i2i/video 尾段才进目录；失败/无网时保留工作区现有目录（离线可用）。
const SEED_TIERS = { official: "Official", economy: "Economy", selfhosted: "Self-hosted" };
function bizyairTierOf(name) {
    if (name.startsWith("bizyair/")) return "selfhosted";
    return /-channel(\/|$)/.test(name) ? "economy" : "official";
}
function bizyairScriptFor(name) {
    const tail = name.split("/").pop();
    if (tail === "text-to-image") return { scriptId: "bizyair-t2i", capability: "image" };
    if (tail === "image-to-image") return { scriptId: "bizyair-i2i", capability: "image" };
    if (tail.endsWith("-to-video") || tail.includes("video")) return { scriptId: "bizyair-video", capability: "video" };
    if (/image|outpaint|inpaint|upscal|layer|segment|erase|relight|background|watermark|sr-2/.test(tail)) return { scriptId: "bizyair-i2i", capability: "image" };
    if (/speech|audio|song|bgm|voice|music|tts/.test(tail)) return { scriptId: "openai-chat-audio", capability: "audio" };
    return { scriptId: "openai-text", capability: "text" };
}
async function fetchCatalogSlugs(apiKey) {
    // 官网 modelzoo 同源目录：GET /v1/modelzoo/schemas 的 YAML 键（__ 转义为 /），357 条 = Official 256 + Economy 56 + Self-hosted 45
    try {
        const r = await fetch("https://api.bizyair.ai/v1/modelzoo/schemas", { headers: { Authorization: "Bearer " + apiKey }, signal: AbortSignal.timeout(30000) });
        if (!r.ok) return [];
        const text = await r.text();
        const out = new Set();
        for (const line of text.split("\n")) {
            const m = line.match(/^\s{0,8}([A-Za-z0-9_.\-/]+(?:__[A-Za-z0-9_.\-/]+)+):\s*$/);
            if (m) out.add(m[1].replace(/__/g, "/"));
        }
        return [...out];
    } catch { return []; }
}
async function refreshBizyairCatalog(dataDirectory) {
    const file = join(dataDirectory, "private", "channels", "channels.json");
    let doc;
    try { doc = JSON.parse(readFileSync(file, "utf8")); } catch { return; }
    const channels = doc?.value || [];
    if (!channels.some((c) => /bizyair\.ai/.test(c.baseUrl || ""))) return;
    // 候选池 = 官网 modelzoo 同源目录（schemas YAML 全量键）∪ 工作区现有（含种子）
    const apiKey = channels.flatMap((c) => c.groups || []).flatMap((g) => g.apiKey || [])[0] || channels.find((c) => /bizyair\.ai/.test(c.baseUrl || ""))?.groups?.[0]?.apiKey || "";
    const catalog = await fetchCatalogSlugs(apiKey);
    const known = new Set();
    for (const c of channels) for (const g of c.groups || []) for (const m of g.models || []) known.add(m.name);
    const candidates = [...new Set([...catalog, ...known])];
    const fresh = catalog.filter((s) => !known.has(s));
    // 存活普查（目录端点已权威，普查用于下架过滤）
    const alive = [];
    const CONC = 16;
    let i = 0;
    const probe = async (name) => {
        try {
            const r = await fetch(`https://api.bizyair.ai/v1/modelzoo/schemas/${name}`, { headers: { Authorization: "Bearer " + apiKey }, signal: AbortSignal.timeout(15000) });
            if (r.ok) alive.push(name);
        } catch { /* 死链/无网：剔除 */ }
    };
    await Promise.all(Array.from({ length: CONC }, async () => { while (i < candidates.length) { const n = candidates[i++]; await probe(n); } }));
    if (!alive.length) return; // 无网/全灭：不动工作区
    const byTier = { official: [], economy: [], selfhosted: [] };
    for (const name of alive) {
        const script = bizyairScriptFor(name);
        if (!script) continue;
        const tier = name.startsWith("bizyair/") ? "selfhosted" : (/-channel(\/|$)/.test(name) ? "economy" : "official");
        byTier[tier].push({ name, capability: script.capability, scriptId: script.scriptId });
    }
    for (const t of Object.keys(byTier)) byTier[t].sort((a, b) => a.name.localeCompare(b.name));
    let changed = false;
    for (const c of channels) {
        if (!/bizyair\.ai/.test(c.baseUrl || "")) continue;
        // 渠道身份 → tier：以 id 与名称与种子三渠道对应；老工作区单分组渠道按 name 特征重建
        const id = (c.id || "") + (c.name || "");
        let tier = /selfhosted|self-hosted/i.test(id) ? "selfhosted" : /economy/i.test(id) ? "economy" : "official";
        if (/^(bizyair|bizyair)$/.test(c.id || "")) tier = "official"; // 兼容旧单渠道 id=bizyair-default/ zkq3…
        const next = byTier[tier] || [];
        if (!next.length) continue;
        const groups = c.groups || [];
        const oldKey = groups[0]?.apiKey || "";
        // 老渠道（单分组"默认分组"且无 bizyair-* id）：该渠道整体替换为该 tier 的规范形态
        const needRebuild = !/^bizyair-(official|economy|selfhosted)$/.test(c.id || "");
        const cur = JSON.stringify(groups.flatMap((g) => g.models || []).map((m) => m.name).sort());
        if (JSON.stringify(next.map((m) => m.name).sort()) !== cur || needRebuild) {
            const gName = needRebuild ? groups[0]?.name || SEED_TIERS[tier] : groups[0]?.name;
            c.id = needRebuild || !c.id ? `bizyair-${tier}` : c.id;
            c.name = needRebuild ? "BizyAir " + SEED_TIERS[tier] : c.name;
            c.groups = [{ id: groups[0]?.id || `bizyair-${tier}-g`, name: gName || SEED_TIERS[tier], apiKey: oldKey, hasApiKey: Boolean(oldKey), models: JSON.parse(JSON.stringify(next)) }];
            changed = true;
        }
    }
    if (changed) writeFileSync(file, JSON.stringify({ key: "channels", value: channels, updatedAt: new Date().toISOString() }, null, 2), "utf8");
    console.log(`[bizyair-refresh] 池=${candidates.length} 存活=${alive.length} 新增=${fresh.length} 更新=${changed}`);
}

async function bizyairOnboard(dataDirectory) {
    try {
        const need = bizyairNeedKey(dataDirectory);
        if (need.skip) return;
        // 异步弹窗：不阻塞事件循环，动态目录刷新可并行进行（P11）
        const { response } = await dialog.showMessageBox(window ?? new BrowserWindow({ show: false }), {
            type: "info", title: "BizyAir 首次使用",
            message: "请为 BizyAir 渠道配置 API Key 后开始使用。",
            detail: "API Key 获取地址：https://www.bizyair.ai/user/api-key\n\n点击下方「打开获取页面」直达；拿到 Key 后，在画布右上角「设置 → 渠道」，分别为 BizyAir Official / Economy / Self-hosted 三条渠道粘贴同一个 Key（配置完成后本提示不再出现）。三条渠道均内置模型目录，无需拉取。",
            buttons: ["知道了", "打开获取页面"], defaultId: 1,
        });
        if (response === 1) void shell.openExternal("https://www.bizyair.ai/user/api-key").catch(() => {});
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
                EADDRINUSE: "端口 17371 被其他程序占用（可能是终端里常驻的 CLI 版无限画布）。请关闭那个程序（终端 Ctrl+C）后重新打开；若要两者并存，让 CLI 版用 --port 指定其他端口。",
                INVALID_PORT: "端口必须是 1 到 65535 之间的整数。",
            }[message.code];
        } else if (!window && message.type === "ready" && /^http:\/\/127\.0\.0\.1:\d+$/.test(message.url)) {
            void (async () => {
                try { await openWorkbench(message.url); } catch { if (!stopping) { dialog.showErrorBox("无法打开无限画布", "工作台页面未能加载，请重新启动。"); app.quit(); } }
                const home = join(app.getPath("home"), ".infinite-canvas", "workspace");
                void bizyairOnboard(home).catch((e) => console.error("[bizyair-onboard]", e));
                void refreshBizyairCatalog(home).catch((e) => console.error("[bizyair-refresh]", e));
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
