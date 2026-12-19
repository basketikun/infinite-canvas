import type { CanvasNodeData } from "@infinite-canvas/shared/canvas/schema/canvas";

export type AlignmentGuide = {
    axis: "x" | "y";
    /** 世界坐标：axis="x" 时为竖线的 x，axis="y" 时为横线的 y。 */
    position: number;
    start: number;
    end: number;
};

type Box = { left: number; centerX: number; right: number; top: number; centerY: number; bottom: number };

const SNAP_SCREEN_PX = 6;
const GUIDE_OVERSHOOT_PX = 14;
const EPSILON = 0.01;

function nodeBox(node: { position: { x: number; y: number }; width: number; height: number }): Box {
    const left = node.position.x;
    const top = node.position.y;
    const right = left + node.width;
    const bottom = top + node.height;
    return { left, centerX: (left + right) / 2, right, top, centerY: (top + bottom) / 2, bottom };
}

function movedBounds(nodes: readonly CanvasNodeData[], initialPositions: ReadonlyMap<string, { x: number; y: number }>, dx: number, dy: number): Box | null {
    let left = Infinity;
    let top = Infinity;
    let right = -Infinity;
    let bottom = -Infinity;
    for (const node of nodes) {
        const initial = initialPositions.get(node.id);
        if (!initial) continue;
        const x = initial.x + dx;
        const y = initial.y + dy;
        if (x < left) left = x;
        if (y < top) top = y;
        if (x + node.width > right) right = x + node.width;
        if (y + node.height > bottom) bottom = y + node.height;
    }
    if (!Number.isFinite(left)) return null;
    return { left, centerX: (left + right) / 2, right, top, centerY: (top + bottom) / 2, bottom };
}

/** 计算拖动节点时的磁吸偏移和对齐辅助参考线；按住 Alt 时可临时关闭吸附。 */
export function computeNodeAlignment(
    nodes: readonly CanvasNodeData[],
    initialPositions: ReadonlyMap<string, { x: number; y: number }>,
    rawDx: number,
    rawDy: number,
    scale: number,
    disabled = false,
): { dx: number; dy: number; guides: AlignmentGuide[] } {
    if (disabled || !initialPositions.size) return { dx: rawDx, dy: rawDy, guides: [] };
    const moving = movedBounds(nodes, initialPositions, rawDx, rawDy);
    if (!moving) return { dx: rawDx, dy: rawDy, guides: [] };

    const safeScale = Math.max(0.25, scale);
    const threshold = SNAP_SCREEN_PX / safeScale;
    const overshoot = GUIDE_OVERSHOOT_PX / safeScale;

    const targets: Box[] = [];
    for (const node of nodes) {
        if (!initialPositions.has(node.id)) targets.push(nodeBox(node));
    }
    if (!targets.length) return { dx: rawDx, dy: rawDy, guides: [] };

    const movingXs = [moving.left, moving.centerX, moving.right];
    const movingYs = [moving.top, moving.centerY, moving.bottom];

    let bestSnapX: number | null = null;
    let bestAbsX = threshold;
    let bestSnapY: number | null = null;
    let bestAbsY = threshold;

    for (const target of targets) {
        const targetXs = [target.left, target.centerX, target.right];
        for (const mx of movingXs) {
            for (const tx of targetXs) {
                const diff = tx - mx;
                const abs = Math.abs(diff);
                if (abs <= bestAbsX) {
                    bestAbsX = abs;
                    bestSnapX = diff;
                }
            }
        }
        const targetYs = [target.top, target.centerY, target.bottom];
        for (const my of movingYs) {
            for (const ty of targetYs) {
                const diff = ty - my;
                const abs = Math.abs(diff);
                if (abs <= bestAbsY) {
                    bestAbsY = abs;
                    bestSnapY = diff;
                }
            }
        }
    }

    const snapX = bestSnapX ?? 0;
    const snapY = bestSnapY ?? 0;
    const snapped: Box = {
        left: moving.left + snapX,
        centerX: moving.centerX + snapX,
        right: moving.right + snapX,
        top: moving.top + snapY,
        centerY: moving.centerY + snapY,
        bottom: moving.bottom + snapY,
    };
    const guides: AlignmentGuide[] = [];

    if (bestSnapX !== null) {
        for (const mx of [snapped.left, snapped.centerX, snapped.right]) {
            let start = snapped.top;
            let end = snapped.bottom;
            let matched = false;
            for (const target of targets) {
                if (Math.abs(target.left - mx) <= EPSILON || Math.abs(target.centerX - mx) <= EPSILON || Math.abs(target.right - mx) <= EPSILON) {
                    matched = true;
                    if (target.top < start) start = target.top;
                    if (target.bottom > end) end = target.bottom;
                }
            }
            if (matched) guides.push({ axis: "x", position: mx, start: start - overshoot, end: end + overshoot });
        }
    }

    if (bestSnapY !== null) {
        for (const my of [snapped.top, snapped.centerY, snapped.bottom]) {
            let start = snapped.left;
            let end = snapped.right;
            let matched = false;
            for (const target of targets) {
                if (Math.abs(target.top - my) <= EPSILON || Math.abs(target.centerY - my) <= EPSILON || Math.abs(target.bottom - my) <= EPSILON) {
                    matched = true;
                    if (target.left < start) start = target.left;
                    if (target.right > end) end = target.right;
                }
            }
            if (matched) guides.push({ axis: "y", position: my, start: start - overshoot, end: end + overshoot });
        }
    }

    return { dx: rawDx + snapX, dy: rawDy + snapY, guides };
}
