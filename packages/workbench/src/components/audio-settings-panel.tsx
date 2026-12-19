import { type ReactNode } from "react";

import { FadeContent, OptionHighlightGroup, OptionHighlightItem } from "@workbench/components/ui/react-bits";
import { normalizeAudioFormatValue, normalizeAudioSpeedValue, normalizeAudioVoiceValue } from "@workbench/lib/audio-generation";
import { normalizeGenerationOptions, visibleOptions } from "@workbench/lib/generation-options";
import { type CanvasTheme } from "@workbench/lib/canvas-theme";
import type { AiConfig } from "@workbench/stores/use-config-store";

type AudioSettingKey = "audioVoice" | "audioFormat" | "audioSpeed" | "audioInstructions";

type AudioSettingsPanelProps = {
    config: AiConfig;
    onConfigChange: (key: AudioSettingKey, value: string) => void;
    theme: CanvasTheme;
    showTitle?: boolean;
    className?: string;
};

export function AudioSettingsPanel({ config, onConfigChange, theme, showTitle = true, className = "w-[320px] space-y-4 rounded-2xl px-1 py-0.5" }: AudioSettingsPanelProps) {
    const voice = normalizeAudioVoiceValue(config.audioVoice);
    const format = normalizeAudioFormatValue(config.audioFormat);
    const speed = normalizeAudioSpeedValue(config.audioSpeed);
    const options = normalizeGenerationOptions(config.generationOptions);
    const voiceList = visibleOptions(options.audioVoice.filter((option) => option.enabled), voice);
    const formatList = visibleOptions(options.audioFormat.filter((option) => option.enabled), format);
    const speedList = visibleOptions(options.audioSpeed.filter((option) => option.enabled), speed);

    return (
        <FadeContent y={4} duration={0.18} className={className} style={{ color: theme.node.text }} onMouseDown={(event) => event.stopPropagation()}>
            {showTitle ? <div className="text-lg font-semibold">音频设置</div> : null}
            <SettingGroup title="声音" color={theme.node.muted}>
                <OptionHighlightGroup className="grid grid-cols-3 gap-1">
                    {voiceList.map((item) => (
                        <OptionPill key={item.value} value={item.value} selected={voice === item.value} onClick={() => onConfigChange("audioVoice", item.value)}>
                            {item.label}
                        </OptionPill>
                    ))}
                </OptionHighlightGroup>
            </SettingGroup>
            <SettingGroup title="格式" color={theme.node.muted}>
                <OptionHighlightGroup className="grid grid-cols-3 gap-1">
                    {formatList.map((item) => (
                        <OptionPill key={item.value} value={item.value} selected={format === item.value} onClick={() => onConfigChange("audioFormat", item.value)}>
                            {item.label}
                        </OptionPill>
                    ))}
                </OptionHighlightGroup>
            </SettingGroup>
            <SettingGroup title="语速" color={theme.node.muted}>
                <OptionHighlightGroup className="grid grid-cols-4 gap-1">
                    {speedList.map((item) => (
                        <OptionPill key={item.value} value={item.value} selected={speed === item.value} onClick={() => onConfigChange("audioSpeed", item.value)}>
                            {item.label}
                        </OptionPill>
                    ))}
                </OptionHighlightGroup>
                <input
                    type="number"
                    min={0.25}
                    max={4}
                    step={0.05}
                    className="h-9 w-full rounded-xl border border-transparent bg-foreground/[0.045] px-3 text-center text-sm tabular-nums transition-colors duration-150 outline-none focus:border-foreground/25 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                    style={{ color: theme.node.text, WebkitTextFillColor: theme.node.text }}
                    value={config.audioSpeed || "1"}
                    onChange={(event) => onConfigChange("audioSpeed", event.target.value)}
                    onBlur={(event) => onConfigChange("audioSpeed", normalizeAudioSpeedValue(event.target.value))}
                    onMouseDown={(event) => event.stopPropagation()}
                />
            </SettingGroup>
            <SettingGroup title="声音指令" color={theme.node.muted}>
                <textarea
                    value={config.audioInstructions || ""}
                    placeholder="例如：自然、温暖、适合旁白。"
                    className="thin-scrollbar h-20 w-full resize-none rounded-xl border border-transparent bg-foreground/[0.045] px-3 py-2 text-sm leading-5 transition-colors duration-150 outline-none focus:border-foreground/25"
                    style={{ color: theme.node.text }}
                    onChange={(event) => onConfigChange("audioInstructions", event.target.value)}
                    onMouseDown={(event) => event.stopPropagation()}
                />
            </SettingGroup>
        </FadeContent>
    );
}

function OptionPill({ value, selected, onClick, children }: { value: string; selected: boolean; onClick: () => void; children: ReactNode }) {
    return (
        <OptionHighlightItem value={value} selected={selected} className="h-9 px-2" onClick={onClick}>
            {children}
        </OptionHighlightItem>
    );
}

function SettingGroup({ title, color, children }: { title: string; color: string; children: ReactNode }) {
    return (
        <div className="space-y-2.5">
            <div className="text-xs font-medium" style={{ color }}>
                {title}
            </div>
            {children}
        </div>
    );
}
