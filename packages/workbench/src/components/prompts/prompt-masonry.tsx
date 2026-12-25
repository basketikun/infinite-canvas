import { useLayoutEffect, useRef, useState } from "react";

import { PromptCard } from "@workbench/components/prompts/prompt-card";
import type { Prompt } from "@workbench/services/api/prompts";

const MASONRY_GAP = 16;
const MASONRY_MIN_COLUMN_WIDTH = 224;

function computeColumnCount(width: number) {
    if (width <= 0) return 1;
    return Math.max(1, Math.floor((width + MASONRY_GAP) / (MASONRY_MIN_COLUMN_WIDTH + MASONRY_GAP)));
}

/** 提示词瀑布流：按容器实际宽度动态分列，顺序轮流放入各列，加载更多时已有卡片不会换位置。 */
export function PromptMasonry({ items, onOpen, onCopy, onSave }: { items: Prompt[]; onOpen: (item: Prompt) => void; onCopy: (item: Prompt) => void; onSave: (item: Prompt) => void }) {
    const containerRef = useRef<HTMLDivElement>(null);
    const [columnCount, setColumnCount] = useState(2);

    useLayoutEffect(() => {
        const element = containerRef.current;
        if (!element) return;
        const update = (width: number) => {
            const next = computeColumnCount(width);
            setColumnCount((current) => (current === next ? current : next));
        };
        update(element.getBoundingClientRect().width);
        if (typeof ResizeObserver !== "undefined") {
            const observer = new ResizeObserver((entries) => {
                const width = entries[0]?.contentRect.width ?? element.getBoundingClientRect().width;
                update(width);
            });
            observer.observe(element);
            return () => observer.disconnect();
        }
        const onResize = () => update(element.getBoundingClientRect().width);
        window.addEventListener("resize", onResize);
        return () => window.removeEventListener("resize", onResize);
    }, []);

    return <div ref={containerRef} className="w-full min-w-0">
        <div className="flex w-full min-w-0 items-start gap-4">
            {Array.from({ length: columnCount }, (_, column) => <div key={column} className="flex min-w-0 flex-1 flex-col gap-4">
                {items.filter((_, index) => index % columnCount === column).map((item) => <PromptCard key={`${item.sourceId}:${item.id}`} item={item} onOpen={() => onOpen(item)} onCopy={() => onCopy(item)} onSave={() => onSave(item)} />)}
            </div>)}
        </div>
    </div>;
}
