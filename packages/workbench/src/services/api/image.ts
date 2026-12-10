import { nanoid } from "nanoid";

import { channelWrites, resolveModelRequestConfig, type AiConfig } from "@workbench/stores/use-config-store";
import { callScriptsReady } from "@workbench/stores/use-call-script-store";
import { models } from "./models/runtime";
import type { ModelRequestOptions } from "./models/types";
import { geminiImageRatios, geminiScripts } from "@infinite-canvas/model-runtime/call-scripts/gemini";
import type { AiTextMessage } from "@infinite-canvas/shared/model-execution";
import { buildImageReferencePromptText } from "@workbench/lib/image-reference-prompt";
import { computeMediaSize, imageSizePresets, inferMediaRatio, normalizeAspectRatio, parsePixelSize } from "@workbench/lib/media-size";
import type { ReferenceImage } from "@workbench/types/image";

const geminiRatios = new Set(geminiImageRatios);
const geminiWideRatios = new Set(["1:4", "1:8", "4:1", "8:1"]);
const googleModelsWithoutWideRatios = new Set(["gemini-3-pro-image", "gemini-3-pro-image-preview", "gemini-2.5-flash-image", "gemini-2.5-flash-image-preview"]);

function resolveRequestSize(size: string) {
    const value = size.trim();
    if (!value || value.toLowerCase() === "auto") return undefined;
    const requested = normalizeAspectRatio(value);
    const dimensions = parsePixelSize(requested ? computeMediaSize("1k", requested) : value);
    if (!dimensions || !Number.isSafeInteger(dimensions.width) || !Number.isSafeInteger(dimensions.height) || dimensions.width <= 0 || dimensions.height <= 0) {
        throw new Error("图像尺寸格式不支持，请使用 auto、9:16 或 1024x1024");
    }
    return `${dimensions.width}x${dimensions.height}`;
}

function validateImageRatio(call: ReturnType<typeof resolveModelRequestConfig>, ratio: string | undefined) {
    if (call.scriptId !== "gemini-image" || !ratio || call.script !== geminiScripts[0].source) return;
    const nativeGoogle = URL.canParse(call.baseUrl) && new URL(call.baseUrl).hostname === "generativelanguage.googleapis.com";
    const model = call.model.replace(/^models\//, "");
    if (!geminiRatios.has(ratio) || (nativeGoogle && googleModelsWithoutWideRatios.has(model) && geminiWideRatios.has(ratio))) {
        throw new Error(`当前 Gemini 调用方式不支持 ${ratio} 宽高比，请选择模型支持的比例。`);
    }
}

export async function requestEdit(config: AiConfig, prompt: string, references: ReferenceImage[], options?: ModelRequestOptions) {
    return requestGeneration(config, buildImageReferencePromptText(prompt, references), options, references);
}

export async function requestGeneration(config: AiConfig, prompt: string, options?: ModelRequestOptions, references: ReferenceImage[] = []) {
    await Promise.all([callScriptsReady, channelWrites.flush()]);
    const requestConfig = resolveModelRequestConfig(config, config.model || config.imageModel);
    const size = resolveRequestSize(config.size);
    const dimensions = parsePixelSize(config.size);
    const ratio = size ? inferMediaRatio(config.size.trim()) : undefined;
    validateImageRatio(requestConfig, ratio);
    const resolution = dimensions ? Object.keys(imageSizePresets).find((scale) => Object.values(imageSizePresets[scale]).includes(config.size))?.toUpperCase() : undefined;
    const result = await models.generateImages({
        call: requestConfig,
        prompt: config.systemPrompt ? `${config.systemPrompt}\n\n${prompt}` : prompt,
        images: references.map((image) => ({ url: image.url || image.dataUrl, storageKey: image.storageKey })),
        options: {
            size,
            ratio,
            resolution,
            quality: config.quality,
            count: Math.max(1, Math.min(15, Math.floor(Math.abs(Number(config.count)) || 1))),
            background: config.background,
        },
    }, options);
    return result.map((dataUrl) => ({ id: nanoid(), dataUrl }));
}

export async function requestImageQuestion(config: AiConfig, messages: AiTextMessage[], onDelta: (text: string) => void, options?: ModelRequestOptions) {
    await Promise.all([callScriptsReady, channelWrites.flush()]);
    const requestConfig = resolveModelRequestConfig(config, config.model || config.textModel);
    return models.generateText({
        call: requestConfig,
        messages: config.systemPrompt ? [{ role: "system", content: config.systemPrompt }, ...messages] : messages,
    }, { ...options, onEvent: (event) => onDelta(event.text) });
}

