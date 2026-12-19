import { AnimatePresence, LayoutGroup, motion, type HTMLMotionProps } from "motion/react";
import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ComponentProps, type MouseEvent, type ReactNode } from "react";
import { cn } from "@infinite-canvas/plugin-sdk/ui/utils";

export const MOTION_EASE = [0.22, 1, 0.36, 1] as const;
export const MOTION_SPRING = { type: "spring", stiffness: 380, damping: 32, mass: 0.8 } as const;
export const MOTION_TAB_SPRING = { type: "spring", stiffness: 360, damping: 32, mass: 0.85 } as const;
export const MOTION_POPOVER_SPRING = { type: "spring", stiffness: 460, damping: 34, mass: 0.65 } as const;

type AnimatedContentProps = Omit<HTMLMotionProps<"div">, "initial" | "animate" | "exit"> & {
    children: ReactNode;
    distance?: number;
    direction?: "vertical" | "horizontal";
    reverse?: boolean;
    duration?: number;
    delay?: number;
    initialOpacity?: number;
    animateOpacity?: boolean;
    scale?: number;
    spring?: boolean;
};

/** React Bits AnimatedContent — 方向位移动效容器。 */
export function AnimatedContent({
    children,
    distance = 12,
    direction = "vertical",
    reverse = false,
    duration = 0.24,
    delay = 0,
    initialOpacity = 0,
    animateOpacity = true,
    scale = 1,
    spring = false,
    className,
    ...props
}: AnimatedContentProps) {
    const offset = reverse ? -distance : distance;
    const axis = direction === "horizontal" ? "x" : "y";
    return (
        <motion.div
            initial={{
                [axis]: offset,
                ...(animateOpacity ? { opacity: initialOpacity } : {}),
                ...(scale !== 1 ? { scale } : {}),
            }}
            animate={{
                [axis]: 0,
                ...(animateOpacity ? { opacity: 1 } : {}),
                ...(scale !== 1 ? { scale: 1 } : {}),
            }}
            transition={spring ? { ...MOTION_SPRING, delay } : { duration, delay, ease: MOTION_EASE }}
            className={className}
            {...props}
        >
            {children}
        </motion.div>
    );
}

type FadeContentProps = Omit<HTMLMotionProps<"div">, "initial" | "animate" | "exit"> & {
    children: ReactNode;
    blur?: boolean;
    duration?: number;
    delay?: number;
    initialOpacity?: number;
    y?: number;
};

/** React Bits FadeContent — 渐显（可选微模糊）过渡容器。 */
export function FadeContent({
    children,
    blur = false,
    duration = 0.24,
    delay = 0,
    initialOpacity = 0,
    y = 4,
    className,
    ...props
}: FadeContentProps) {
    return (
        <motion.div
            initial={{ opacity: initialOpacity, y, ...(blur ? { filter: "blur(5px)" } : {}) }}
            animate={{ opacity: 1, y: 0, ...(blur ? { filter: "blur(0px)" } : {}) }}
            transition={{ duration, delay, ease: MOTION_EASE }}
            className={className}
            {...props}
        >
            {children}
        </motion.div>
    );
}

type SpotlightCardProps = Omit<HTMLMotionProps<"div">, "children"> & {
    children: ReactNode;
    spotlightColor?: string;
};

/** React Bits SpotlightCard — 跟随指针的柔和聚光卡片（自动适配浅色/深色主题）。 */
export function SpotlightCard({
    children,
    spotlightColor = "color-mix(in srgb, currentColor 7%, transparent)",
    className,
    onMouseMove,
    onMouseEnter,
    onMouseLeave,
    ...props
}: SpotlightCardProps) {
    const cardRef = useRef<HTMLDivElement>(null);
    const [position, setPosition] = useState({ x: 0, y: 0 });
    const [opacity, setOpacity] = useState(0);

    const handleMove = (event: MouseEvent<HTMLDivElement>) => {
        const rect = cardRef.current?.getBoundingClientRect();
        if (rect) setPosition({ x: event.clientX - rect.left, y: event.clientY - rect.top });
        onMouseMove?.(event);
    };

    return (
        <motion.div
            ref={cardRef}
            onMouseMove={handleMove}
            onMouseEnter={(event) => { setOpacity(1); onMouseEnter?.(event); }}
            onMouseLeave={(event) => { setOpacity(0); onMouseLeave?.(event); }}
            className={cn("relative overflow-hidden", className)}
            {...props}
        >
            <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 transition-opacity duration-300 ease-out motion-reduce:hidden"
                style={{
                    opacity,
                    background: `radial-gradient(280px circle at ${position.x}px ${position.y}px, ${spotlightColor}, transparent 75%)`,
                }}
            />
            {children}
        </motion.div>
    );
}

type ClickSparkProps = {
    children: ReactNode;
    sparkColor?: string;
    sparkSize?: number;
    sparkRadius?: number;
    sparkCount?: number;
    duration?: number;
    className?: string;
};

/** React Bits ClickSpark — 轻量点击微火花反馈，自动尊重 prefers-reduced-motion。 */
export function ClickSpark({
    children,
    sparkColor = "currentColor",
    sparkSize = 7,
    sparkRadius = 16,
    sparkCount = 8,
    duration = 320,
    className,
}: ClickSparkProps) {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const sparksRef = useRef<{ x: number; y: number; angle: number; startTime: number }[]>([]);
    const frameRef = useRef<number | null>(null);

    const draw = useCallback(() => {
        const canvas = canvasRef.current;
        const context = canvas?.getContext("2d");
        if (!canvas || !context) return;
        const now = performance.now();
        context.clearRect(0, 0, canvas.width, canvas.height);
        const color = sparkColor === "currentColor" ? getComputedStyle(canvas).color : sparkColor;
        sparksRef.current = sparksRef.current.filter((spark) => {
            const elapsed = now - spark.startTime;
            if (elapsed >= duration) return false;
            const progress = elapsed / duration;
            const eased = progress * (2 - progress);
            const distance = eased * sparkRadius;
            const length = sparkSize * (1 - eased);
            const x1 = spark.x + distance * Math.cos(spark.angle);
            const y1 = spark.y + distance * Math.sin(spark.angle);
            const x2 = spark.x + (distance + length) * Math.cos(spark.angle);
            const y2 = spark.y + (distance + length) * Math.sin(spark.angle);
            context.strokeStyle = color;
            context.globalAlpha = 1 - eased;
            context.lineWidth = 1.5;
            context.lineCap = "round";
            context.beginPath();
            context.moveTo(x1, y1);
            context.lineTo(x2, y2);
            context.stroke();
            return true;
        });
        if (sparksRef.current.length) {
            frameRef.current = window.requestAnimationFrame(draw);
        } else {
            frameRef.current = null;
        }
    }, [duration, sparkColor, sparkRadius, sparkSize]);

    useEffect(() => () => {
        if (frameRef.current !== null) window.cancelAnimationFrame(frameRef.current);
    }, []);

    const trigger = (event: MouseEvent<HTMLDivElement>) => {
        if (typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
        const canvas = canvasRef.current;
        if (!canvas) return;
        const rect = canvas.getBoundingClientRect();
        if (canvas.width !== Math.round(rect.width) || canvas.height !== Math.round(rect.height)) {
            canvas.width = Math.max(1, Math.round(rect.width));
            canvas.height = Math.max(1, Math.round(rect.height));
        }
        const x = event.clientX - rect.left;
        const y = event.clientY - rect.top;
        const startTime = performance.now();
        for (let index = 0; index < sparkCount; index += 1) {
            sparksRef.current.push({ x, y, angle: (2 * Math.PI * index) / sparkCount, startTime });
        }
        if (frameRef.current === null) frameRef.current = window.requestAnimationFrame(draw);
    };

    return (
        <div className={cn("relative inline-flex", className)} onClick={trigger}>
            <canvas ref={canvasRef} aria-hidden="true" className="pointer-events-none absolute -inset-3 z-20 size-[calc(100%+1.5rem)]" />
            {children}
        </div>
    );
}

type OptionGroupContextValue = {
    id: string;
    hovered: string | null;
    setHovered: (value: string | null) => void;
};

const OptionGroupContext = createContext<OptionGroupContextValue | null>(null);

/** 统一的整体轨道式选项容器，使参数面板与侧栏、分段控件保持一致的整体感与弹簧动效。 */
export function OptionHighlightGroup({ children, className }: { children: ReactNode; className?: string }) {
    const id = useId();
    const [hovered, setHovered] = useState<string | null>(null);
    return (
        <OptionGroupContext.Provider value={{ id, hovered, setHovered }}>
            <LayoutGroup id={`option-group-${id}`}>
                <div className={cn("rounded-xl bg-foreground/[0.045] p-1", className)} onMouseLeave={() => setHovered(null)}>
                    {children}
                </div>
            </LayoutGroup>
        </OptionGroupContext.Provider>
    );
}

type OptionHighlightItemProps = {
    value: string;
    selected: boolean;
    disabled?: boolean;
    roundedClassName?: string;
    className?: string;
    onClick: () => void;
    children: ReactNode;
};

export function OptionHighlightItem({
    value,
    selected,
    disabled = false,
    roundedClassName = "rounded-[8px]",
    className,
    onClick,
    children,
}: OptionHighlightItemProps) {
    const group = useContext(OptionGroupContext);
    const isHovered = !disabled && group?.hovered === value && !selected;
    return (
        <button
            type="button"
            disabled={disabled}
            aria-pressed={selected}
            className={cn(
                "relative cursor-pointer border-0 bg-transparent text-sm transition-[color,opacity,transform] duration-150 active:scale-[0.97] motion-reduce:active:scale-100 disabled:cursor-not-allowed disabled:opacity-35",
                selected ? "font-medium text-foreground" : "text-foreground/65 hover:text-foreground",
                roundedClassName,
                className,
            )}
            onMouseEnter={() => { if (!disabled) group?.setHovered(value); }}
            onMouseDown={(event) => event.stopPropagation()}
            onClick={onClick}
        >
            <AnimatePresence>
                {isHovered && group ? (
                    <motion.span
                        layoutId={`option-hover-${group.id}`}
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        transition={{ layout: MOTION_TAB_SPRING, opacity: { duration: 0.14 } }}
                        aria-hidden="true"
                        className={cn("pointer-events-none absolute inset-0 bg-foreground/[0.05]", roundedClassName)}
                    />
                ) : null}
            </AnimatePresence>
            {selected && group ? (
                <motion.span
                    layoutId={`option-active-${group.id}`}
                    transition={MOTION_TAB_SPRING}
                    aria-hidden="true"
                    className={cn("pointer-events-none absolute inset-0 bg-background ring-1 ring-foreground/[0.08] dark:bg-white/[0.12] dark:ring-white/[0.08]", roundedClassName)}
                />
            ) : null}
            <span className="relative z-10 flex size-full items-center justify-center">{children}</span>
        </button>
    );
}

/** 流光骨架屏占位块，自动适配浅深主题并尊重系统减弱动态效果。 */
export function Skeleton({ className, ...props }: ComponentProps<"div">) {
    return (
        <div
            aria-hidden="true"
            className={cn("relative overflow-hidden rounded-md bg-foreground/[0.065]", className)}
            {...props}
        >
            <motion.span
                className="pointer-events-none absolute inset-0 bg-gradient-to-r from-transparent via-foreground/[0.08] to-transparent"
                initial={{ x: "-100%" }}
                animate={{ x: "100%" }}
                transition={{ duration: 1.35, repeat: Infinity, ease: "linear" }}
            />
        </div>
    );
}
