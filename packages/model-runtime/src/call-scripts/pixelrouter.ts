import type { CallScript } from "@infinite-canvas/shared/models";
import { createCallScriptSource } from "./template.js";

// 两个入口共享报价和回执校验。导出脚本时各自包含完整源码。
const protocol = String.raw`const { capability, model, baseUrl, apiKey, prompt, images, videos, audios, options, taskId, utils } = params;
const origin = "https://pixelrouter.ai";
if (![origin, origin + "/v1"].includes(baseUrl.replace(/\/+$/, ""))) {
    throw new Error("MODEL_CONFIG_MISSING");
}
const sandbox = /^pr_test_[0-9a-f]{48}$/.test(apiKey);
if (!sandbox && !/^pr_live_[0-9a-f]{64}$/.test(apiKey)) {
    throw new Error("MODEL_INVALID_KEY");
}
const isVideo = capability === "video";
// 每次仅提交一个结果，可另存脚本修改美元上限。
const maxCost = isVideo ? 2 : 0.25;

function checkId(id) {
    const prefix = sandbox ? "gen_" : "live_";
    if (typeof id !== "string" || !id.startsWith(prefix) ||
        !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id.slice(prefix.length))) {
        throw new Error("MODEL_RESULT_MISSING");
    }
}

function readOutput(job, id, expectedModel) {
    if (job.id !== id || job.type !== capability || job.sandbox !== sandbox ||
        (expectedModel !== "auto" && job.model !== expectedModel)) {
        throw new Error("MODEL_RESULT_MISSING");
    }
    if (job.status === "pending" || job.status === "unknown") {
        return null;
    }
    if (job.status === "failed") {
        if (taskId) {
            return false;
        }
        throw new Error("MODEL_TASK_FAILED");
    }
    if (job.status !== "completed" || typeof job.output !== "string" ||
        !(sandbox ? job.output.startsWith("/media/") : job.output.startsWith("https://"))) {
        throw new Error("MODEL_RESULT_MISSING");
    }
    const url = new URL(job.output, origin);
    if (url.protocol !== "https:" || url.username || url.password || url.port ||
        (sandbox && url.origin !== origin)) {
        throw new Error("MODEL_RESULT_MISSING");
    }
    return url.href;
}

if (taskId) {
    checkId(taskId);
    const job = await utils.http.get("/generations/" + taskId);
    const url = readOutput(job, taskId, model);
    if (url === false) {
        return { status: "failed" };
    }
    if (!url) {
        return { status: "pending" };
    }
    return {
        status: "completed",
        result: { url },
    };
}

if (!isVideo && options.count !== 1) {
    throw new Error("Pixel Router request failed", { cause: { data: "Pixel Router 每次生成一张图片，请将数量设为 1。" } });
}
if (sandbox && (images.length || videos.length || audios.length)) {
    throw new Error("Pixel Router request failed", { cause: { data: "沙盒仅返回示例，请移除参考素材。" } });
}
const input = {
    model,
    prompt,
    type: capability,
    max_cost: maxCost,
};
if (options.ratio && !(isVideo && options.mode === "frames" && images.length)) {
    // 画布的图片预设可能以 1536:864 等像素比传入，部分档位会对齐像素。
    const [width, height] = options.ratio.split(":").map(Number);
    const ratios = ["1:1", "2:1", "2:3", "3:2", "3:4", "4:3", "16:9", "9:16", "21:9", "9:21"];
    input.aspect_ratio = ratios.find((ratio) => {
        const [x, y] = ratio.split(":").map(Number);
        return Math.abs(width * y / (height * x) - 1) < 0.01;
    }) || options.ratio;
}
async function reference(source) {
    const url = new URL(await utils.toPublicUrl(source));
    if (url.protocol !== "https:" || url.username || url.password || url.port) {
        throw new Error("SCRIPT_STORAGE_PUBLIC_URL_REQUIRED");
    }
    return url.href;
}
if (!sandbox) {
    if (options.resolution) {
        input.resolution = options.resolution.toLowerCase();
    }
    if (isVideo) {
        input.duration = Number(options.seconds);
    }
    if (isVideo && options.mode === "frames" && images.length) {
        if (images.length > 2 || videos.length || audios.length) {
            throw new Error("SCRIPT_VIDEO_REFERENCES_UNSUPPORTED");
        }
        input.first_frame = await reference(images[0]);
        if (images[1]) {
            input.last_frame = await reference(images[1]);
        }
    } else {
        for (const [field, sources] of [
            ["reference_images", images],
            ["reference_videos", videos],
            ["reference_audio", audios],
        ]) {
            if (sources.length) {
                input[field] = await Promise.all(sources.map(reference));
            }
        }
    }
}

async function quote() {
    const result = await utils.http.post("/quotes", { ...input });
    if (result.error || result.sandbox !== sandbox || result.type !== capability ||
        !result.model || result.model === "auto" || (input.model !== "auto" && result.model !== input.model) ||
        !Number.isFinite(result.cost_usd) || result.cost_usd < 0 || result.cost_usd > maxCost) {
        throw new Error("Pixel Router quote request failed");
    }
    return result;
}
if (model === "auto") {
    input.model = (await quote()).model;
}
const { cost_usd } = await quote();
const balance = await utils.http.get("/balance");
if (balance.sandbox !== sandbox || balance.frozen !== false ||
    !Number.isFinite(balance.available_usd) ||
    cost_usd > Math.min(balance.available_usd, balance.key_remaining_usd ?? Infinity)) {
    throw new Error("MODEL_LIMITED");
}
// 零价账户也要求正数上限。提交后仅按回执查询，不重复扣款。
const job = await utils.http.post("/generations", {
    ...input,
    max_cost: cost_usd || 0.000001,
}, {
    headers: { "Idempotency-Key": crypto.randomUUID() },
});
checkId(job.id);
const url = readOutput(job, job.id, input.model);
if (isVideo) {
    return url || { id: job.id };
}
if (url) {
    return [url];
}
const image = await utils.poll(
    () => utils.http.get("/generations/" + job.id),
    (state) => readOutput(state, job.id, input.model),
);
return [image];`;

export const pixelRouterScripts: CallScript[] = [
    {
        id: "pixelrouter-image",
        name: "Pixel Router 协议生图",
        description: "报价：POST /v1/quotes\n生图 / 编辑：POST /v1/generations\n每次一张，最高 0.25 美元。沙盒仅返回示例。参考素材需要公开链接。",
        logo: "/icons/pixelrouter.svg",
        capability: "image",
        source: createCallScriptSource("image", protocol),
    },
    {
        id: "pixelrouter-video",
        name: "Pixel Router 协议视频",
        description: "报价：POST /v1/quotes\n创建：POST /v1/generations\n查询：GET /v1/generations/{id}\n每次最高 2 美元。沙盒仅返回示例。参考素材需要公开链接。",
        logo: "/icons/pixelrouter.svg",
        capability: "video",
        source: createCallScriptSource("video", protocol),
    },
];
