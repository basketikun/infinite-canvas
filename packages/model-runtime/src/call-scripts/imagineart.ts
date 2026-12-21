import type { CallScript } from "@infinite-canvas/shared/models";
import { createCallScriptSource } from "./template.js";

// ImagineArt 的输入字段按模型严格校验，未声明的字段会被拒绝；
// 这里只发送目录中生图与视频模型共同声明的字段，专用模型可另存脚本后调整。
export const imagineartScripts: CallScript[] = [
    {
        id: "imagineart-image",
        name: "ImagineArt 协议生图",
        description: "创建：POST /v1/image/generate\n查询：GET /v1/generations/{id}/status\n参考图需公开链接，并选择支持 image_urls 的编辑模型。",
        logo: "/icons/imagineart.png",
        capability: "image",
        source: createCallScriptSource("image", String.raw`const { model, prompt, images, options, utils } = params;
// 各生图模型共同支持的比例；原始比例换算为最接近的一项。
const supportedRatios = ["1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3"];
let aspectRatio;
if (options.ratio) {
    const [width, height] = options.ratio.split(":").map(Number);
    const target = width / height;
    aspectRatio = supportedRatios.reduce((best, item) => {
        const [currentWidth, currentHeight] = item.split(":").map(Number);
        const [bestWidth, bestHeight] = best.split(":").map(Number);
        return Math.abs(currentWidth / currentHeight - target) < Math.abs(bestWidth / bestHeight - target) ? item : best;
    });
}
const input = {
    prompt,
    ...(aspectRatio ? { aspect_ratio: aspectRatio } : {}),
};
if (images.length) {
    input.image_urls = await Promise.all(
        images.map((image) => utils.toPublicUrl(image)),
    );
}
const results = await Promise.all(
    Array.from({ length: options.count }, async () => {
        const created = await utils.http.post("/image/generate", {
            model,
            input,
        });
        if (created.status === "error" || !created.data?.id) {
            throw new Error(
                created.message
                    ? "image request failed: " + created.message
                    : "image request failed",
            );
        }
        // 创建只返回任务，图片结果在状态查询的 data.images 中。
        return utils.poll(
            () => utils.http.get(
                "/generations/" + encodeURIComponent(created.data.id) + "/status",
            ),
            (state) => {
                if (state.status === "error" || state.data?.status === "failed") {
                    throw new Error(
                        state.message
                            ? "image request failed: " + state.message
                            : "image request failed",
                    );
                }
                if (state.data?.status !== "completed") {
                    return null;
                }
                const urls = (state.data.images || [])
                    .map((image) => image?.url)
                    .filter(Boolean);
                if (!urls.length) {
                    throw new Error("image request failed");
                }
                return urls.map((url) => ({ url }));
            },
            {
                intervalMs: 3000,
                timeoutMs: 600000,
            },
        );
    }),
);
return results.flat();`),
    },
    {
        id: "imagineart-video",
        name: "ImagineArt 协议视频",
        description: "创建：POST /v1/video/generate\n查询：GET /v1/generations/{id}/status\n首尾帧与多素材参考需选择目录中对应的模型变体，素材需公开链接。",
        logo: "/icons/imagineart.png",
        capability: "video",
        source: createCallScriptSource("video", String.raw`const {
    model,
    prompt,
    images,
    videos,
    audios,
    taskId,
    options,
    utils,
} = params;
if (taskId) {
    const state = await utils.http.get(
        "/generations/" + encodeURIComponent(taskId) + "/status",
    );
    if (state.status === "error") {
        return { status: "failed" };
    }
    if (state.data?.status === "completed") {
        const url = state.data.videos?.[0]?.url;
        if (!url) {
            return { status: "failed" };
        }
        return {
            status: "completed",
            result: { url },
        };
    }
    if (["pending", "processing"].includes(state.data?.status)) {
        return { status: "pending" };
    }
    return { status: "failed" };
}
const referenceMode =
    options.mode === "reference" || videos.length > 0 || audios.length > 0;
if (!referenceMode && images.length > 2) {
    throw new Error("SCRIPT_VIDEO_REFERENCES_UNSUPPORTED");
}
const input = {
    prompt,
    // Kling 系列在目录中把时长声明为字符串，其余模型使用数字。
    duration: model.startsWith("kling-")
        ? String(options.seconds)
        : Number(options.seconds),
    aspect_ratio: options.ratio,
    resolution: options.resolution,
};
if (referenceMode) {
    if (images.length) {
        input.reference_image_urls = await Promise.all(
            images.map((image) => utils.toPublicUrl(image)),
        );
    }
    if (videos.length) {
        input.reference_video_urls = await Promise.all(
            videos.map((video) => utils.toPublicUrl(video)),
        );
    }
    if (audios.length) {
        input.reference_audio_urls = await Promise.all(
            audios.map((audio) => utils.toPublicUrl(audio)),
        );
    }
} else if (images.length) {
    input.image_url = await utils.toPublicUrl(images[0]);
    if (images[1]) {
        input.end_image_url = await utils.toPublicUrl(images[1]);
    }
}
const created = await utils.http.post("/video/generate", {
    model,
    input,
});
if (created.status === "error" || !created.data?.id) {
    throw new Error(
        created.message
            ? "video request failed: " + created.message
            : "video request failed",
    );
}
return { id: created.data.id };`),
    },
];
