import { generationLevelLabels } from "@workbench/constant/labels";
import { type ReactNode, useState } from "react";
import { Switch } from "@infinite-canvas/plugin-sdk/ui/switch";

import { type CanvasTheme } from "@workbench/lib/canvas-theme";
import { FadeContent, OptionHighlightGroup, OptionHighlightItem } from "@workbench/components/ui/react-bits";
import { normalizeGenerationOptions, visibleOptions } from "@workbench/lib/generation-options";
import { computeMediaSize, inferMediaRatio, inferMediaScale, mediaRatioOptions, mediaScaleOptions, parseAspectRatio, parsePixelSize, readMediaDimensions } from "@workbench/lib/media-size";
import { ArrowLeftRight } from "lucide-react";
import type { AiConfig } from "@workbench/stores/use-config-store";

export const imageQualityOptions = [
    { value: "auto", label: "自动" },
    { value: "low", label: "低" },
    { value: "medium", label: "中" },
    { value: "high", label: "高" },
    { value: "xhigh", label: "极高" },
    { value: "max", label: "最高" },
];
const DIMENSION_STEP = 16;

export const imageAspectOptions = mediaRatioOptions.map((item) => ({ value: item.value, label: item.value === "auto" ? "自动" : item.value }));
export const imageScaleOptions = mediaScaleOptions.map((value) => ({ value, label: value === "auto" ? "自动" : value }));

type ImageSettingKey = "quality" | "size" | "imageScale" | "count" | "background";

type ImageSettingsPanelProps = {
    config: AiConfig;
    onConfigChange: (key: ImageSettingKey, value: string) => void;
    onConfigPatch?: (patch: Partial<Record<ImageSettingKey, string>>) => void;
    theme: CanvasTheme;
    showTitle?: boolean;
    className?: string;
    /** 固定宽高比时只保留质量、分辨率与透明背景。 */
    fixedRatio?: string;
};

export function ImageSettingsPanel({ config, onConfigChange, onConfigPatch, theme, showTitle = true, fixedRatio, className = "w-[320px] space-y-4 rounded-2xl px-1 py-0.5" }: ImageSettingsPanelProps) {
    const [snapDimensionToStep, setSnapDimensionToStep] = useState(true);
    const quality = config.quality || "auto";
    const count = Math.max(1, Math.floor(Math.abs(Number(config.count)) || 1));
    const activeSize = config.size || "auto";
    const transparentBackground = config.background === "transparent";
    const selectedScale = inferMediaScale(activeSize, config.imageScale);
    const selectedRatio = fixedRatio ?? inferMediaRatio(activeSize);
    const hasExplicitPixels = Boolean(parsePixelSize(activeSize));
    const autoDimensions = !hasExplicitPixels && selectedScale === "auto";
    const dimensions = readMediaDimensions(activeSize, selectedScale, selectedRatio);
    const options = normalizeGenerationOptions(config.generationOptions);
    const qualityList = visibleOptions(options.quality.filter((option) => option.enabled), quality);
    const scaleList = visibleOptions(options.imageScale.filter((option) => option.enabled), selectedScale);
    const ratioEntries = options.imageRatio.map((option) => ({ ...option, ...(parseAspectRatio(option.value) ?? { width: 0, height: 0 }) }));
    const ratioList = visibleOptions(ratioEntries.filter((option) => option.enabled), selectedRatio)
        .map((option) => ({ ...option, ...(parseAspectRatio(option.value) ?? { width: 0, height: 0 }) }));
    const countList = visibleOptions(options.imageCount.filter((option) => option.enabled), String(count))
        .map((option) => option.label === option.value ? { ...option, label: `${option.value} 张` } : option)
        .sort((a, b) => Number(a.value) - Number(b.value));
    const applyPatch = (patch: Partial<Record<ImageSettingKey, string>>) => {
        if (onConfigPatch) {
            onConfigPatch(patch);
            return;
        }
        for (const [key, value] of Object.entries(patch)) {
            if (value !== undefined) onConfigChange(key as ImageSettingKey, value);
        }
    };
    const applySize = (scale: string, ratio: string) => applyPatch({ imageScale: scale, size: computeMediaSize(scale, ratio) });
    const selectScale = (scale: string) => {
        if (fixedRatio) {
            applySize(scale, fixedRatio);
            return;
        }
        if (scale === "auto" && selectedScale === "auto") return;
        const nextScale = scale === selectedScale ? "auto" : scale;
        applySize(nextScale, selectedRatio);
    };
    const selectRatio = (ratio: string) => applySize(selectedScale, ratio);
    const updateDimension = (key: "width" | "height", value: number | null) => {
        const next = Math.max(1, Math.floor(value || dimensions[key] || 1024));
        const parsedRatio = autoDimensions ? parseAspectRatio(selectedRatio) : null;
        const width = key === "width"
            ? next
            : parsedRatio
                ? Math.max(1, Math.round((next * parsedRatio.width) / parsedRatio.height))
                : dimensions.width || 1024;
        const height = key === "height"
            ? next
            : parsedRatio
                ? Math.max(1, Math.round((next * parsedRatio.height) / parsedRatio.width))
                : dimensions.height || 1024;
        const nextSize = `${alignDimension(width, snapDimensionToStep)}x${alignDimension(height, snapDimensionToStep)}`;
        applyPatch({ size: nextSize, imageScale: inferMediaScale(nextSize) });
    };

    return (
        <FadeContent
            y={4}
            duration={0.18}
            className={`@container ${className}`}
            style={{ color: theme.node.text }}
            onMouseDown={(event) => {
                event.stopPropagation();
                if (event.target instanceof HTMLInputElement) return;
                if (document.activeElement instanceof HTMLInputElement && event.currentTarget.contains(document.activeElement)) document.activeElement.blur();
            }}
        >
            {showTitle ? <div className="text-lg font-semibold">图像设置</div> : null}
            <div className="space-y-2.5">
                <SettingTitle color={theme.node.muted}>质量</SettingTitle>
                <OptionHighlightGroup className="grid grid-cols-3 gap-1 @min-[22rem]:grid-cols-6">
                    {qualityList.map((item) => (
                        <OptionPill key={item.value} value={item.value} selected={quality === item.value} onClick={() => onConfigChange("quality", item.value)}>
                            {item.label}
                        </OptionPill>
                    ))}
                </OptionHighlightGroup>
            </div>
            {fixedRatio ? null : <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-3">
                        <SettingTitle color={theme.node.muted}>尺寸</SettingTitle>
                        <div className="flex items-center gap-2">
                            <span className="text-xs font-medium" style={{ color: theme.node.muted }}>
                                16 倍数对齐
                            </span>
                            <span title="输入完成后自动向上补成 16 的倍数" onMouseDown={(event) => event.stopPropagation()}>
                                <ParameterSwitch label="16 倍数对齐" checked={snapDimensionToStep} onChange={setSnapDimensionToStep} />
                            </span>
                        </div>
                    </div>
                    <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2.5">
                        <DimensionInput prefix="W" value={dimensions.width} disabled={selectedRatio === "auto"} auto={autoDimensions} theme={theme} alignToStep={snapDimensionToStep} onChange={(value) => updateDimension("width", value)} />
                        <ArrowLeftRight className="size-4 opacity-45" aria-hidden="true" />
                        <DimensionInput prefix="H" value={dimensions.height} disabled={selectedRatio === "auto"} auto={autoDimensions} theme={theme} alignToStep={snapDimensionToStep} onChange={(value) => updateDimension("height", value)} />
                    </div>
                </div>}
            <div className="space-y-2.5">
                <SettingTitle color={theme.node.muted}>分辨率</SettingTitle>
                <OptionHighlightGroup className="grid grid-cols-4 gap-1">
                    {scaleList.map((item) => (
                        <OptionPill key={item.value} value={item.value} selected={selectedScale === item.value} onClick={() => selectScale(item.value)}>
                            {item.label}
                        </OptionPill>
                    ))}
                </OptionHighlightGroup>
            </div>
            {fixedRatio ? null : <div className="space-y-2.5">
                    <SettingTitle color={theme.node.muted}>宽高比</SettingTitle>
                    <OptionHighlightGroup className="grid grid-cols-4 gap-1 @min-[22rem]:grid-cols-5">
                        {ratioList.map((item) => (
                            <OptionHighlightItem
                                key={item.value}
                                value={item.value}
                                selected={selectedRatio === item.value}
                                className="h-[64px]"
                                onClick={() => selectRatio(item.value)}
                            >
                                <span className="flex flex-col items-center justify-center gap-1.5">
                                    <AspectIcon width={item.width} height={item.height} />
                                    <span className="text-xs">{item.value === "auto" ? "自动" : item.value}</span>
                                </span>
                            </OptionHighlightItem>
                        ))}
                    </OptionHighlightGroup>
                </div>}
            <div className="flex items-center gap-3">
                <div className="shrink-0"><SettingTitle color={theme.node.muted}>透明背景</SettingTitle></div>
                <span className="min-w-0 flex-1 text-xs @min-[22rem]:truncate" style={{ color: theme.node.muted, opacity: 0.75 }}>
                    开启后生成无背景的透明图像（仅部分模型可用）
                </span>
                <span className="shrink-0" onMouseDown={(event) => event.stopPropagation()}>
                    <ParameterSwitch label="透明背景" checked={transparentBackground} onChange={(checked) => onConfigChange("background", checked ? "transparent" : "")} />
                </span>
            </div>
            {fixedRatio ? null : <div className="space-y-2.5">
                    <SettingTitle color={theme.node.muted}>生成张数</SettingTitle>
                    <OptionHighlightGroup className="grid grid-cols-4 gap-1 @min-[22rem]:grid-cols-6">
                        {countList.map((item) => (
                            <OptionPill key={item.value} value={item.value} selected={count === Number(item.value)} onClick={() => onConfigChange("count", item.value)}>
                                {item.label}
                            </OptionPill>
                        ))}
                    </OptionHighlightGroup>
                </div>}
        </FadeContent>
    );
}

function ParameterSwitch({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
    return <Switch size="sm" className="image-parameter-switch" aria-label={label} checked={checked} onCheckedChange={onChange}
        onKeyDown={(event) => {
            if (event.key === "ArrowLeft" && checked) onChange(false);
            if (event.key === "ArrowRight" && !checked) onChange(true);
        }} />;
}

export function imageQualityLabel(value: string) {
    return imageQualityOptions.some((item) => item.value === value) ? generationLevelLabels[value] : value;
}

export function imageSizeLabel(size: string, storedScale?: string) {
    const scale = inferMediaScale(size, storedScale);
    const ratio = inferMediaRatio(size);
    const scaleText = scale === "auto" ? "" : scale.toUpperCase();
    if (ratio === "auto" || !size || size === "auto") {
        return scaleText ? `${scaleText} · 自动` : "自动";
    }
    if (!scaleText) return ratio;
    return `${scaleText} · ${ratio}`;
}

function OptionPill({ value, selected, onClick, children }: { value: string; selected: boolean; onClick: () => void; children: ReactNode }) {
    return (
        <OptionHighlightItem value={value} selected={selected} className="h-9 whitespace-nowrap px-2" onClick={onClick}>
            {children}
        </OptionHighlightItem>
    );
}

function DimensionInput({ prefix, value, disabled, auto = false, theme, alignToStep, onChange }: { prefix: string; value: number; disabled: boolean; auto?: boolean; theme: CanvasTheme; alignToStep: boolean; onChange: (value: number | null) => void }) {
    const commit = (input: HTMLInputElement) => {
        const raw = input.value.trim();
        const parsed = Number(raw);
        if (auto && (!raw || !Number.isFinite(parsed) || parsed <= 0)) {
            input.value = "";
            return;
        }
        const next = alignDimension(Math.max(1, Math.floor(parsed || value || 1024)), alignToStep);
        input.value = String(next);
        if (!auto && next === value) return;
        onChange(next);
    };

    return (
        <label className="flex h-9 overflow-hidden rounded-xl text-sm" style={{ background: theme.node.fill, color: theme.node.text, opacity: disabled ? 0.55 : 1 }}>
            <span className="grid w-9 place-items-center" style={{ color: theme.node.muted }}>
                {prefix}
            </span>
            <input
                type="number"
                min={1}
                disabled={disabled}
                placeholder={disabled || auto ? "自动" : undefined}
                className="min-w-0 flex-1 bg-transparent px-2 outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                defaultValue={disabled || auto ? "" : value || ""}
                key={`${prefix}-${disabled || auto ? "auto" : value}`}
                onBlur={(event) => commit(event.currentTarget)}
                onKeyDown={(event) => {
                    if (event.key === "Enter") event.currentTarget.blur();
                }}
                onMouseDown={(event) => event.stopPropagation()}
            />
        </label>
    );
}

function AspectIcon({ width, height }: { width: number; height: number }) {
    if (!width || !height) return null;
    const ratio = width / height;
    const boxWidth = ratio >= 1 ? 20 : Math.max(9, 20 * ratio);
    const boxHeight = ratio >= 1 ? Math.max(9, 20 / ratio) : 20;
    return (
        <span className="grid h-6 w-8 place-items-center">
            <span className="rounded-[3px] border-[1.75px] border-current" style={{ width: boxWidth, height: boxHeight }} />
        </span>
    );
}

function SettingTitle({ children, color }: { children: string; color: string }) {
    return (
        <div className="text-xs font-medium" style={{ color }}>
            {children}
        </div>
    );
}

function alignDimension(value: number, enabled: boolean) {
    return enabled ? Math.ceil(value / DIMENSION_STEP) * DIMENSION_STEP : value;
}
