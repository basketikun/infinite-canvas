import assert from "node:assert/strict";
import { test } from "node:test";
import { nodeMetadataSchema } from "@infinite-canvas/shared/canvas/schema/canvas";
import { generationRecordSchemas } from "@infinite-canvas/shared/sync-records";
import type { ImageModelRequest } from "@infinite-canvas/shared/model-execution";
import { createMemoryStorage } from "./helpers/storage";
import { initializeStorage } from "../src/services/storage/runtime";
import { initializeModels } from "../src/services/api/models/runtime";
import {
    computeMediaSize,
    findPresetRatio,
    inferMediaRatio,
    inferMediaScale,
    readMediaDimensions,
} from "../src/lib/media-size";

const capturedOptions: ImageModelRequest["options"][] = [];
initializeStorage(createMemoryStorage());
initializeModels({
    generateImages: async (request) => {
        capturedOptions.push(request.options);
        return ["data:image/png;base64,AA=="];
    },
    generateText: async () => "",
    generateAudio: async () => new Blob(),
    createVideoTask: async () => { throw new Error("UNUSED"); },
    queryVideoTask: async () => { throw new Error("UNUSED"); },
    fetchText: async () => { throw new Error("UNUSED"); },
});
const { resolveImageRequestParams, requestGeneration } = await import("../src/services/api/image");
const { imageSizeLabel } = await import("../src/components/image-settings-panel");
const { buildGenerationConfig, resolveNodeImageScale } = await import("../src/lib/canvas/canvas-generation-helpers");
const { applyNodeConfigPatch } = await import("../src/lib/canvas/canvas-node-factory");
const { createModelChannel, createModelGroup, defaultConfig, encodeGroupModel, useConfigStore } = await import("../src/stores/use-config-store");
const { workspaceModelMethods } = await import("../src/lib/plugins/models");
import type { AiConfig } from "../src/stores/use-config-store";

test("media-size 支持 1K/2K/4K 与宽高比自动共存，自定义非预设像素回退为 auto", () => {
    assert.equal(inferMediaScale("auto", "4k"), "4k");
    assert.equal(inferMediaScale("auto", "2k"), "2k");
    assert.equal(inferMediaScale("auto", "1k"), "1k");
    assert.equal(inferMediaScale("auto", "auto"), "auto");
    assert.equal(inferMediaScale("auto", undefined), "auto");

    // 老数据缺省 imageScale：预设像素推导档位，裸比例和自定义非预设像素推导为 auto
    assert.equal(inferMediaScale("1024x1024"), "1k");
    assert.equal(inferMediaScale("2048x1152"), "2k");
    assert.equal(inferMediaScale("2880x2880"), "4k");
    assert.equal(inferMediaScale("3840x2160"), "4k");
    assert.equal(inferMediaScale("1:1"), "auto");
    assert.equal(inferMediaScale("1200x800"), "auto");
    assert.equal(inferMediaScale("3200x1600"), "auto");

    // 宽高比自动时不错误计算具体像素，W/H 保持 0 占位
    assert.deepEqual(readMediaDimensions("auto", "4k", "auto"), { width: 0, height: 0 });
    assert.deepEqual(readMediaDimensions("auto", "auto", "auto"), { width: 0, height: 0 });
    assert.deepEqual(readMediaDimensions("1:1", "auto", "1:1"), { width: 1024, height: 1024 });
    assert.deepEqual(readMediaDimensions("2880x2880", "4k", "1:1"), { width: 2880, height: 2880 });

    assert.equal(computeMediaSize("4k", "auto"), "auto");
    assert.equal(computeMediaSize("4k", "1:1"), "2880x2880");
    assert.equal(computeMediaSize("auto", "1:1"), "1:1");
    assert.equal(findPresetRatio("2880x2880"), "1:1");
    assert.equal(findPresetRatio("3840x2160"), "16:9");
    assert.equal(findPresetRatio("1200x800"), undefined);
    assert.equal(inferMediaRatio("auto"), "auto");
});

test("imageSizeLabel 清晰展示 4K · 自动、4K · 1:1、1:1、自动及老数据回退", () => {
    assert.equal(imageSizeLabel("auto", "4k"), "4K · 自动");
    assert.equal(imageSizeLabel("auto", "2k"), "2K · 自动");
    assert.equal(imageSizeLabel("auto", "1k"), "1K · 自动");
    assert.equal(imageSizeLabel("auto", "auto"), "自动");
    assert.equal(imageSizeLabel("auto"), "自动");
    assert.equal(imageSizeLabel("1:1", "auto"), "1:1");
    assert.equal(imageSizeLabel("1:1"), "1:1");
    assert.equal(imageSizeLabel("21:9", "auto"), "21:9");
    assert.equal(imageSizeLabel("2880x2880", "4k"), "4K · 1:1");
    assert.equal(imageSizeLabel("3840x1648", "4k"), "4K · 21:9");
    assert.equal(imageSizeLabel("2880x2880"), "4K · 1:1");
    assert.equal(imageSizeLabel("1024x1024"), "1K · 1:1");
    assert.equal(imageSizeLabel("1200x800"), "3:2");
});

test("resolveImageRequestParams 正确生成所有分辨率与宽高比传参组合", () => {
    // 1K / 2K / 4K + 宽高比自动
    assert.deepEqual(resolveImageRequestParams("auto", "4k"), {
        size: undefined,
        ratio: undefined,
        resolution: "4K",
    });
    assert.deepEqual(resolveImageRequestParams("auto", "2k"), {
        size: undefined,
        ratio: undefined,
        resolution: "2K",
    });
    assert.deepEqual(resolveImageRequestParams("auto", "1k"), {
        size: undefined,
        ratio: undefined,
        resolution: "1K",
    });

    // 自动 + 自动
    assert.deepEqual(resolveImageRequestParams("auto", "auto"), {
        size: undefined,
        ratio: undefined,
        resolution: undefined,
    });
    assert.deepEqual(resolveImageRequestParams("auto"), {
        size: undefined,
        ratio: undefined,
        resolution: undefined,
    });

    // 自动 + 具体比例（不强行按 1K 预设折算像素）
    assert.deepEqual(resolveImageRequestParams("21:9", "auto"), {
        size: undefined,
        ratio: "21:9",
        resolution: undefined,
    });
    assert.deepEqual(resolveImageRequestParams("21:9"), {
        size: undefined,
        ratio: "21:9",
        resolution: undefined,
    });
    assert.deepEqual(resolveImageRequestParams("1:1", "auto"), {
        size: undefined,
        ratio: "1:1",
        resolution: undefined,
    });
    assert.deepEqual(resolveImageRequestParams("1:1"), {
        size: undefined,
        ratio: "1:1",
        resolution: undefined,
    });

    // 4K + 具体比例（像素预设与裸比例+档位均使用规范比例而非未约分 2880:2880）
    assert.deepEqual(resolveImageRequestParams("3840x1648", "4k"), {
        size: "3840x1648",
        ratio: "21:9",
        resolution: "4K",
    });
    assert.deepEqual(resolveImageRequestParams("21:9", "4k"), {
        size: "3840x1648",
        ratio: "21:9",
        resolution: "4K",
    });
    assert.deepEqual(resolveImageRequestParams("2880x2880", "4k"), {
        size: "2880x2880",
        ratio: "1:1",
        resolution: "4K",
    });
    assert.deepEqual(resolveImageRequestParams("1:1", "4k"), {
        size: "2880x2880",
        ratio: "1:1",
        resolution: "4K",
    });
    assert.deepEqual(resolveImageRequestParams("3840x2160", "4k"), {
        size: "3840x2160",
        ratio: "16:9",
        resolution: "4K",
    });

    // 老数据缺省 imageScale 回退
    assert.deepEqual(resolveImageRequestParams("2880x2880"), {
        size: "2880x2880",
        ratio: "1:1",
        resolution: "4K",
    });
    assert.deepEqual(resolveImageRequestParams("1024x1024"), {
        size: "1024x1024",
        ratio: "1:1",
        resolution: "1K",
    });

    // 自定义 WxH（非预设像素）
    assert.deepEqual(resolveImageRequestParams("1200x800"), {
        size: "1200x800",
        ratio: "1200:800",
        resolution: undefined,
    });
    assert.deepEqual(resolveImageRequestParams("3200x1600", "auto"), {
        size: "3200x1600",
        ratio: "3200:1600",
        resolution: undefined,
    });

    // 非法格式保持报错
    assert.throws(() => resolveImageRequestParams("invalid"), /图像尺寸格式不支持/);
    assert.throws(() => resolveImageRequestParams("4:1"), /图像宽高比不能超过 3:1/);
});

test("requestGeneration 端到端透传 4K + auto、auto + 1:1、4K + 1:1 与老数据选项", async () => {
    capturedOptions.length = 0;

    const group = createModelGroup({
        id: "g1",
        name: "默认分组",
        apiKey: "test-key",
        models: [{ name: "gemini-2.5-flash-image", capability: "image", scriptId: "gemini-image" }],
    });
    const channel = createModelChannel({ id: "c1", name: "测试渠道", baseUrl: "https://provider.example/v1", groups: [group] });
    const model = encodeGroupModel(group.id, "gemini-2.5-flash-image");
    const baseConfig: AiConfig = {
        ...defaultConfig,
        channels: [channel],
        models: [model],
        model,
        imageModel: model,
        quality: "high",
        count: "1",
    };

    await requestGeneration({ ...baseConfig, size: "auto", imageScale: "4k" }, "4K 自动测试");
    await requestGeneration({ ...baseConfig, size: "21:9", imageScale: "auto" }, "自动 21:9 测试");
    await requestGeneration({ ...baseConfig, size: "1:1", imageScale: "auto" }, "自动 1:1 测试");
    await requestGeneration({ ...baseConfig, size: "auto", imageScale: "auto" }, "自动 自动 测试");
    await requestGeneration({ ...baseConfig, size: "3840x1648", imageScale: "4k" }, "4K 21:9 测试");
    await requestGeneration({ ...baseConfig, size: "2880x2880", imageScale: "4k" }, "4K 1:1 测试");
    await requestGeneration({ ...baseConfig, size: "2880x2880", imageScale: undefined }, "老数据 4K 1:1 回退");
    await requestGeneration({ ...baseConfig, size: "1200x800", imageScale: undefined }, "自定义 WxH");

    assert.deepEqual(capturedOptions, [
        { size: undefined, ratio: undefined, resolution: "4K", quality: "high", count: 1, background: "" },
        { size: undefined, ratio: "21:9", resolution: undefined, quality: "high", count: 1, background: "" },
        { size: undefined, ratio: "1:1", resolution: undefined, quality: "high", count: 1, background: "" },
        { size: undefined, ratio: undefined, resolution: undefined, quality: "high", count: 1, background: "" },
        { size: "3840x1648", ratio: "21:9", resolution: "4K", quality: "high", count: 1, background: "" },
        { size: "2880x2880", ratio: "1:1", resolution: "4K", quality: "high", count: 1, background: "" },
        { size: "2880x2880", ratio: "1:1", resolution: "4K", quality: "high", count: 1, background: "" },
        { size: "1200x800", ratio: "1200:800", resolution: undefined, quality: "high", count: 1, background: "" },
    ]);
});

test("插件 models.generateImage 保持只传 size 兼容，同时支持可选 scale/resolution", async () => {
    capturedOptions.length = 0;

    const group = createModelGroup({
        id: "g-plugin",
        name: "默认分组",
        apiKey: "test-key",
        models: [{ name: "gemini-2.5-flash-image", capability: "image", scriptId: "gemini-image" }],
    });
    const channel = createModelChannel({ id: "c-plugin", name: "测试渠道", baseUrl: "https://provider.example/v1", groups: [group] });
    const model = encodeGroupModel(group.id, "gemini-2.5-flash-image");
    const previous = useConfigStore.getState().config;
    useConfigStore.setState({
        config: {
            ...defaultConfig,
            channels: [channel],
            models: [model],
            model,
            imageModel: model,
            size: "auto",
            imageScale: "4k",
            quality: "auto",
        },
    });
    const context = { caller: "test-plugin", signal: new AbortController().signal } as Parameters<typeof workspaceModelMethods.generateImage>[1];
    try {
        // 1. 缺省透传宿主 4K + auto
        await workspaceModelMethods.generateImage({ prompt: "默认继承" }, context);
        // 2. 老插件只传 size: "1024x1024"，不被宿主 4K 污染
        await workspaceModelMethods.generateImage({ prompt: "旧插件只传像素", size: "1024x1024" }, context);
        // 3. 老插件只传 size: "auto"，不被宿主 4K 污染
        await workspaceModelMethods.generateImage({ prompt: "旧插件只传自动", size: "auto" }, context);
        // 4. 新插件传 size: "auto" + resolution: "2K"
        await workspaceModelMethods.generateImage({ prompt: "新插件 2K 自动", size: "auto", resolution: "2K" }, context);
        // 5. 新插件只传 scale: "1k"（沿用宿主 auto 比例）
        await workspaceModelMethods.generateImage({ prompt: "新插件 1K 自动", scale: "1k" }, context);
        // 6. 插件只传裸比例 "21:9"（不补 1K 像素，不被宿主 4K 污染）
        await workspaceModelMethods.generateImage({ prompt: "插件裸比例 21:9", size: "21:9" }, context);
    } finally {
        useConfigStore.setState({ config: previous });
    }

    assert.deepEqual(capturedOptions.map(({ size, ratio, resolution }) => ({ size, ratio, resolution })), [
        { size: undefined, ratio: undefined, resolution: "4K" },
        { size: "1024x1024", ratio: "1:1", resolution: "1K" },
        { size: undefined, ratio: undefined, resolution: undefined },
        { size: undefined, ratio: undefined, resolution: "2K" },
        { size: undefined, ratio: undefined, resolution: "1K" },
        { size: undefined, ratio: "21:9", resolution: undefined },
    ]);
});

test("画布节点配置与 schema 兼容老节点与新 imageScale 字段", () => {
    const globalConfig: AiConfig = {
        ...defaultConfig,
        size: "auto",
        imageScale: "4k",
    };

    // 新节点未设置 size/imageScale：继承全局 4K + auto
    assert.equal(resolveNodeImageScale(undefined, globalConfig.imageScale), "4k");
    const freshConfig = buildGenerationConfig(globalConfig, undefined, "image");
    assert.equal(freshConfig.size, "auto");
    assert.equal(freshConfig.imageScale, "4k");

    // 老节点仅设置 size: "1024x1024"：不被全局 4K 污染，回退为 1K
    const oldNode = {
        id: "img-old",
        type: "image",
        title: "旧图",
        position: { x: 0, y: 0 },
        width: 320,
        height: 320,
        metadata: { size: "1024x1024" },
    };
    const oldConfig = buildGenerationConfig(globalConfig, oldNode, "image");
    assert.equal(oldConfig.size, "1024x1024");
    assert.equal(oldConfig.imageScale, undefined);
    assert.deepEqual(resolveImageRequestParams(oldConfig.size, oldConfig.imageScale), {
        size: "1024x1024",
        ratio: "1:1",
        resolution: "1K",
    });

    // 新节点设置 size: "auto", imageScale: "2k"
    const newNode = {
        ...oldNode,
        id: "img-new",
        metadata: { size: "auto", imageScale: "2k" },
    };
    const newConfig = buildGenerationConfig(globalConfig, newNode, "image");
    assert.equal(newConfig.size, "auto");
    assert.equal(newConfig.imageScale, "2k");

    // 空白节点切到「自动 + 21:9」时预览框仍按 21:9 比例计算尺寸
    const ratioPatchedNode = applyNodeConfigPatch(
        { ...oldNode, id: "img-21-9", metadata: {} },
        { size: "21:9", imageScale: "auto" },
    );
    assert.ok(Math.abs(ratioPatchedNode.width / ratioPatchedNode.height - 21 / 9) < 0.01);
    assert.equal(ratioPatchedNode.metadata?.size, "21:9");
    assert.equal(ratioPatchedNode.metadata?.imageScale, "auto");

    // Schema 向后兼容
    assert.equal(nodeMetadataSchema.parse({ size: "auto", imageScale: "4k" }).imageScale, "4k");
    assert.equal(nodeMetadataSchema.parse({ size: "2880x2880" }).imageScale, undefined);

    const baseLog = {
        id: "log-1",
        createdAt: Date.now(),
        title: "测试",
        time: "2026-12-25 12:00:00",
        prompt: "测试",
        model: "test-model",
        references: [],
        durationMs: 100,
        size: "auto",
        status: "success" as const,
        successCount: 1,
        failCount: 0,
        imageCount: 1,
        quality: "auto",
        images: [],
    };
    const parsedWithScale = generationRecordSchemas.image.parse({
        ...baseLog,
        config: { model: "m", imageModel: "m", quality: "auto", size: "auto", imageScale: "4k", count: "1" },
    });
    assert.equal(parsedWithScale.config.imageScale, "4k");
    const parsedLegacy = generationRecordSchemas.image.parse({
        ...baseLog,
        config: { model: "m", imageModel: "m", quality: "auto", size: "2880x2880", count: "1" },
    });
    assert.equal(parsedLegacy.config.imageScale, undefined);
});
