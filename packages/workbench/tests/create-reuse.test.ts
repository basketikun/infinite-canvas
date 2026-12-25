import assert from "node:assert/strict";
import { test } from "node:test";
import { generationRecordSchemas } from "@infinite-canvas/shared/sync-records";
import { createMemoryStorage } from "./helpers/storage";
import { initializeStorage } from "../src/services/storage/runtime";
import {
    isRuntimeOptionKey,
    runtimeOptionKeys,
    runtimeOptionsFromLog,
    type RuntimeOptions,
} from "../src/pages/create/create-runtime-config";
import {
    buildAudioLog,
    buildImageLog,
    buildVideoLog,
    type AudioLog,
    type ImageLog,
    type VideoLog,
} from "../src/services/create/logs";
import type { AiConfig } from "../src/stores/use-config-store";

initializeStorage(createMemoryStorage());
const { defaultConfig } = await import("../src/stores/use-config-store");

function makeImageLog(config: ImageLog["config"]): ImageLog {
    return {
        kind: "image",
        id: "img-log-1",
        generationId: "gen-img-1",
        sessionId: "sess-1",
        slots: [{ id: "slot-1" }],
        createdAt: 1_700_000_000_000,
        title: "图片测试",
        prompt: "画一只橘猫",
        time: "2026-12-25 12:00:00",
        model: config.imageModel || config.model,
        config,
        references: [],
        durationMs: 1000,
        successCount: 1,
        failCount: 0,
        imageCount: Number(config.count) || 1,
        size: config.size,
        quality: config.quality,
        status: "success",
        images: [],
    };
}

function makeVideoLog(config: VideoLog["config"]): VideoLog {
    return {
        kind: "video",
        id: "vid-log-1",
        generationId: "gen-vid-1",
        sessionId: "sess-1",
        createdAt: 1_700_000_000_000,
        title: "视频测试",
        prompt: "镜头缓慢推进",
        time: "2026-12-25 12:00:00",
        model: config.videoModel || config.model,
        config,
        references: [],
        durationMs: 2000,
        size: config.size,
        resolution: config.vquality,
        seconds: config.videoSeconds,
        status: "success",
    };
}

function makeAudioLog(config: AudioLog["config"]): AudioLog {
    return {
        kind: "audio",
        id: "aud-log-1",
        generationId: "gen-aud-1",
        sessionId: "sess-1",
        createdAt: 1_700_000_000_000,
        title: "音频测试",
        prompt: "温暖自然的中文旁白",
        time: "2026-12-25 12:00:00",
        model: config.audioModel || config.model,
        config,
        references: [],
        durationMs: 500,
        size: "",
        status: "success",
    };
}

test("runtimeOptionKeys 包含图片/视频/音频临时参数，且不包含模型字段", () => {
    const expected = [
        "size", "imageScale", "quality", "count", "background",
        "videoSize", "vquality", "videoSeconds", "videoGenerateAudio", "videoWatermark", "videoMode",
        "audioVoice", "audioFormat", "audioSpeed", "audioInstructions",
    ];
    for (const key of expected) {
        assert.equal(isRuntimeOptionKey(key), true, `expected ${key} in runtimeOptionKeys`);
        assert.ok((runtimeOptionKeys as readonly string[]).includes(key));
    }
    for (const modelKey of ["model", "imageModel", "videoModel", "audioModel", "textModel"]) {
        assert.equal(isRuntimeOptionKey(modelKey), false, `model key ${modelKey} must not be in runtimeOptionKeys`);
    }
});

test("buildImageLog 与 buildAudioLog 补存 background 与 audioInstructions，且 schema 兼容旧记录", () => {
    const config: AiConfig = {
        ...defaultConfig,
        model: "g1::old-model",
        imageModel: "g1::img-model",
        audioModel: "g1::aud-model",
        size: "auto",
        imageScale: "4k",
        quality: "high",
        count: "2",
        background: "transparent",
        audioVoice: "nova",
        audioFormat: "wav",
        audioSpeed: "1.25",
        audioInstructions: "温柔、舒缓、适合旁白",
    };

    const imageLog = buildImageLog("测试图片", config.imageModel, config, [], "sess-1", 2);
    assert.equal(imageLog.config.background, "transparent");
    assert.equal(imageLog.config.imageScale, "4k");

    const parsedImage = generationRecordSchemas.image.parse(imageLog);
    assert.equal(parsedImage.config.background, "transparent");
    const parsedLegacyImage = generationRecordSchemas.image.parse({
        ...imageLog,
        config: { model: "m", imageModel: "m", quality: "auto", size: "2880x2880", count: "1" },
    });
    assert.equal(parsedLegacyImage.config.background, undefined);

    const audioLog = buildAudioLog("测试音频", config.audioModel, config, "sess-1");
    assert.equal(audioLog.config.audioInstructions, "温柔、舒缓、适合旁白");

    const parsedAudio = generationRecordSchemas.audio.parse(audioLog);
    assert.equal(parsedAudio.config.audioInstructions, "温柔、舒缓、适合旁白");
    const parsedLegacyAudio = generationRecordSchemas.audio.parse({
        ...audioLog,
        config: { model: "m", audioModel: "m", audioVoice: "alloy", audioFormat: "mp3", audioSpeed: "1" },
    });
    assert.equal(parsedLegacyAudio.config.audioInstructions, undefined);
});

test("图片记录复用：覆盖 4K + auto、auto + 21:9、4K + 1:1、旧记录缺 imageScale、background，且不改模型", () => {
    const currentEffective: AiConfig = {
        ...defaultConfig,
        model: "g-current::current-model",
        imageModel: "g-current::current-image-model",
        videoModel: "g-current::current-video-model",
        audioModel: "g-current::current-audio-model",
        size: "1:1",
        imageScale: "4k",
        quality: "low",
        count: "1",
        background: "",
    };

    // 1. 4K + auto + transparent background
    const log4kAuto = makeImageLog({
        model: "g-old::old-model",
        imageModel: "g-old::old-image-model",
        size: "auto",
        imageScale: "4k",
        quality: "high",
        count: "3",
        background: "transparent",
    });
    const patch4kAuto = runtimeOptionsFromLog(log4kAuto);
    assert.deepEqual(patch4kAuto, {
        size: "auto",
        imageScale: "4k",
        quality: "high",
        count: "3",
        background: "transparent",
    });
    assert.equal("model" in patch4kAuto, false);
    assert.equal("imageModel" in patch4kAuto, false);
    const mergedAfter4k = { ...currentEffective, ...patch4kAuto };
    assert.equal(mergedAfter4k.model, "g-current::current-model");
    assert.equal(mergedAfter4k.imageModel, "g-current::current-image-model");

    // 2. 从 4K + transparent 切换到 auto + 21:9（必须清除残留的 4k 与 transparent）
    const prevRuntime: RuntimeOptions = { ...patch4kAuto };
    const logAuto219 = makeImageLog({
        model: "g-old::another-model",
        imageModel: "g-old::another-image-model",
        size: "21:9",
        imageScale: "auto",
        quality: "auto",
        count: "1",
        background: "",
    });
    const nextAfter219: RuntimeOptions = { ...prevRuntime, ...runtimeOptionsFromLog(logAuto219) };
    assert.deepEqual(nextAfter219, {
        size: "21:9",
        imageScale: "auto",
        quality: "auto",
        count: "1",
        background: "",
    });

    // 3. 从 4K 切换到 auto + auto，也不残留 4k
    const logAutoAuto = makeImageLog({
        model: "g-old::m",
        imageModel: "g-old::m",
        size: "auto",
        imageScale: "auto",
        quality: "medium",
        count: "2",
    });
    const nextAfterAutoAuto: RuntimeOptions = { ...prevRuntime, ...runtimeOptionsFromLog(logAutoAuto) };
    assert.equal(nextAfterAutoAuto.size, "auto");
    assert.equal(nextAfterAutoAuto.imageScale, "auto");
    assert.equal(nextAfterAutoAuto.quality, "medium");
    assert.equal(nextAfterAutoAuto.count, "2");
    // 旧记录没有 background 时不强行覆盖
    assert.equal(nextAfterAutoAuto.background, "transparent");

    // 4. 4K + 1:1
    const log4k11 = makeImageLog({
        model: "g-old::m",
        imageModel: "g-old::m",
        size: "2880x2880",
        imageScale: "4k",
        quality: "xhigh",
        count: "4",
        background: "",
    });
    assert.deepEqual(runtimeOptionsFromLog(log4k11), {
        size: "2880x2880",
        imageScale: "4k",
        quality: "xhigh",
        count: "4",
        background: "",
    });

    // 5. 旧记录缺 imageScale：2880x2880 推导出 4k，裸比例 21:9 推导出 auto（不残留旧 4k）
    const legacy4k = makeImageLog({
        model: "g-old::m",
        imageModel: "g-old::m",
        size: "2880x2880",
        quality: "high",
        count: "2",
    });
    assert.deepEqual(runtimeOptionsFromLog(legacy4k), {
        size: "2880x2880",
        imageScale: "4k",
        quality: "high",
        count: "2",
    });

    const legacyRatioOnly = makeImageLog({
        model: "g-old::m",
        imageModel: "g-old::m",
        size: "21:9",
        quality: "auto",
        count: "1",
    });
    const nextAfterLegacyRatio: RuntimeOptions = { ...prevRuntime, ...runtimeOptionsFromLog(legacyRatioOnly) };
    assert.equal(nextAfterLegacyRatio.size, "21:9");
    assert.equal(nextAfterLegacyRatio.imageScale, "auto");
});

test("视频记录复用：映射 size -> videoSize 并回填全部视频参数，不改模型也不覆盖图片 size", () => {
    const log = buildVideoLog(
        "海浪拍岸",
        "g-old::old-video-model",
        {
            ...defaultConfig,
            model: "g-old::old-model",
            videoModel: "g-old::old-video-model",
            size: "1920x1080",
            vquality: "1080",
            videoSeconds: "10",
            videoGenerateAudio: "false",
            videoWatermark: "true",
            videoMode: "reference",
        },
        [],
        "sess-1",
    );

    const patch = runtimeOptionsFromLog(log);
    assert.deepEqual(patch, {
        videoSize: "1920x1080",
        vquality: "1080",
        videoSeconds: "10",
        videoGenerateAudio: "false",
        videoWatermark: "true",
        videoMode: "reference",
    });
    assert.equal("size" in patch, false);
    assert.equal("model" in patch, false);
    assert.equal("videoModel" in patch, false);

    const prevRuntime: RuntimeOptions = { size: "2880x2880", imageScale: "4k", videoSize: "1280x720" };
    const effective: AiConfig = {
        ...defaultConfig,
        model: "g-cur::cur-model",
        videoModel: "g-cur::cur-video-model",
    };
    const merged = { ...effective, ...prevRuntime, ...patch };
    assert.equal(merged.videoSize, "1920x1080");
    assert.equal(merged.vquality, "1080");
    assert.equal(merged.videoSeconds, "10");
    assert.equal(merged.videoGenerateAudio, "false");
    assert.equal(merged.videoWatermark, "true");
    assert.equal(merged.videoMode, "reference");
    assert.equal(merged.size, "2880x2880");
    assert.equal(merged.imageScale, "4k");
    assert.equal(merged.model, "g-cur::cur-model");
    assert.equal(merged.videoModel, "g-cur::cur-video-model");

    // 确认 makeVideoLog 也能正常处理 auto
    const autoVideoLog = makeVideoLog({
        model: "g-old::m",
        videoModel: "g-old::m",
        size: "auto",
        vquality: "720",
        videoSeconds: "-1",
        videoGenerateAudio: "true",
        videoWatermark: "false",
        videoMode: "frames",
    });
    assert.deepEqual(runtimeOptionsFromLog(autoVideoLog), {
        videoSize: "auto",
        vquality: "720",
        videoSeconds: "-1",
        videoGenerateAudio: "true",
        videoWatermark: "false",
        videoMode: "frames",
    });
});

test("音频记录复用：回填 voice/format/speed/audioInstructions，兼容旧记录且不改模型", () => {
    const log = makeAudioLog({
        model: "g-old::old-model",
        audioModel: "g-old::old-audio-model",
        audioVoice: "shimmer",
        audioFormat: "flac",
        audioSpeed: "1.15",
        audioInstructions: "轻快、明亮的播报语气",
    });

    const patch = runtimeOptionsFromLog(log);
    assert.deepEqual(patch, {
        audioVoice: "shimmer",
        audioFormat: "flac",
        audioSpeed: "1.15",
        audioInstructions: "轻快、明亮的播报语气",
    });
    assert.equal("model" in patch, false);
    assert.equal("audioModel" in patch, false);

    const effective: AiConfig = {
        ...defaultConfig,
        model: "g-cur::cur-model",
        audioModel: "g-cur::cur-audio-model",
    };
    const merged = { ...effective, ...patch };
    assert.equal(merged.model, "g-cur::cur-model");
    assert.equal(merged.audioModel, "g-cur::cur-audio-model");
    assert.equal(merged.audioInstructions, "轻快、明亮的播报语气");

    // 新记录 audioInstructions 为空字符串时清空输入框原有指令
    const emptyInstructionsLog = makeAudioLog({
        model: "g-old::m",
        audioModel: "g-old::m",
        audioVoice: "alloy",
        audioFormat: "mp3",
        audioSpeed: "1",
        audioInstructions: "",
    });
    const cleared: RuntimeOptions = { ...patch, ...runtimeOptionsFromLog(emptyInstructionsLog) };
    assert.equal(cleared.audioInstructions, "");

    // 旧记录缺 audioInstructions 时不报错也不覆盖当前指令
    const legacyAudioLog = makeAudioLog({
        model: "g-old::m",
        audioModel: "g-old::m",
        audioVoice: "echo",
        audioFormat: "opus",
        audioSpeed: "0.9",
    });
    const legacyPatch = runtimeOptionsFromLog(legacyAudioLog);
    assert.equal("audioInstructions" in legacyPatch, false);
    const mergedLegacy: RuntimeOptions = { ...patch, ...legacyPatch };
    assert.deepEqual(mergedLegacy, {
        audioVoice: "echo",
        audioFormat: "opus",
        audioSpeed: "0.9",
        audioInstructions: "轻快、明亮的播报语气",
    });
});
