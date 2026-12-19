import { generationLevelLabels } from "@workbench/constant/labels";
import { type ReactNode } from "react";

import { FadeContent, OptionHighlightGroup, OptionHighlightItem } from "@workbench/components/ui/react-bits";
import { type CanvasTheme } from "@workbench/lib/canvas-theme";
import type { AiConfig } from "@workbench/stores/use-config-store";
import type { ReasoningEffort } from "@infinite-canvas/shared/model-execution";

const reasoningEffortOptions: ReasoningEffort[] = ["auto", "low", "medium", "high", "xhigh"];

type TextSettingsPanelProps = {
    config: AiConfig;
    onConfigChange: (key: "reasoningEffort", value: ReasoningEffort) => void;
    theme: CanvasTheme;
    className?: string;
};

export function TextSettingsPanel({ config, onConfigChange, theme, className = "space-y-4" }: TextSettingsPanelProps) {
    return (
        <FadeContent y={4} duration={0.18} className={className} style={{ color: theme.node.text }} onMouseDown={(event) => event.stopPropagation()}>
            <div className="text-lg font-semibold">文本设置</div>
            <div className="space-y-2.5">
                <div className="text-sm font-medium" style={{ color: theme.node.muted }}>
                    推理强度
                </div>
                <OptionHighlightGroup className="grid grid-cols-5 gap-1">
                    {reasoningEffortOptions.map((value) => (
                        <OptionPill key={value} value={value} selected={config.reasoningEffort === value} onClick={() => onConfigChange("reasoningEffort", value)}>
                            {generationLevelLabels[value]}
                        </OptionPill>
                    ))}
                </OptionHighlightGroup>
            </div>
        </FadeContent>
    );
}

export function reasoningEffortLabel(value: ReasoningEffort) {
    return reasoningEffortOptions.includes(value) ? generationLevelLabels[value] : value;
}

function OptionPill({ value, selected, onClick, children }: { value: string; selected: boolean; onClick: () => void; children: ReactNode }) {
    return (
        <OptionHighlightItem value={value} selected={selected} className="h-9 px-2" onClick={onClick}>
            {children}
        </OptionHighlightItem>
    );
}
