import { inferMediaScale } from "@workbench/lib/media-size";
import type { CreateLog } from "@workbench/services/create/logs";
import type { AiConfig } from "@workbench/stores/use-config-store";

/** 创作页运行时可临时调整的生成参数；偏好设置中的值作为每次打开页面时的默认值。 */
export const runtimeOptionKeys = [
    "quality", "size", "imageScale", "count", "background",
    "videoSize", "vquality", "videoSeconds", "videoGenerateAudio", "videoWatermark", "videoMode",
    "audioVoice", "audioFormat", "audioSpeed", "audioInstructions",
] as const;

export type RuntimeOptionKey = (typeof runtimeOptionKeys)[number];

export function isRuntimeOptionKey(key: PropertyKey): key is RuntimeOptionKey {
    return typeof key === "string" && (runtimeOptionKeys as readonly string[]).includes(key);
}

export type RuntimeOptions = Partial<Pick<AiConfig, RuntimeOptionKey>>;

/** 从创作记录提取可回填到当前会话临时配置的参数；忽略所有模型字段，不覆盖全局默认偏好。 */
export function runtimeOptionsFromLog(log: CreateLog): RuntimeOptions {
    if (!log.config) return {};
    if (log.kind === "image") {
        const size = log.config.size || "auto";
        const patch: RuntimeOptions = {
            size,
            imageScale: inferMediaScale(size, log.config.imageScale),
        };
        if (log.config.quality) patch.quality = log.config.quality;
        if (log.config.count) patch.count = log.config.count;
        if (log.config.background !== undefined) patch.background = log.config.background;
        return patch;
    }
    if (log.kind === "video") {
        const patch: RuntimeOptions = {};
        if (log.config.size) patch.videoSize = log.config.size;
        if (log.config.vquality) patch.vquality = log.config.vquality;
        if (log.config.videoSeconds) patch.videoSeconds = log.config.videoSeconds;
        if (log.config.videoGenerateAudio) patch.videoGenerateAudio = log.config.videoGenerateAudio;
        if (log.config.videoWatermark) patch.videoWatermark = log.config.videoWatermark;
        if (log.config.videoMode) patch.videoMode = log.config.videoMode;
        return patch;
    }
    const patch: RuntimeOptions = {};
    if (log.config.audioVoice) patch.audioVoice = log.config.audioVoice;
    if (log.config.audioFormat) patch.audioFormat = log.config.audioFormat;
    if (log.config.audioSpeed) patch.audioSpeed = log.config.audioSpeed;
    if (log.config.audioInstructions !== undefined) patch.audioInstructions = log.config.audioInstructions;
    return patch;
}
