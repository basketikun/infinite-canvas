import type { ReadonlyCanvasNode } from "@infinite-canvas/plugin-sdk";

const MEDIA_MIME_BY_EXTENSION: Record<string, string> = {
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    jfif: "image/jpeg",
    png: "image/png",
    webp: "image/webp",
    gif: "image/gif",
    bmp: "image/bmp",
    svg: "image/svg+xml",
    avif: "image/avif",
    mp4: "video/mp4",
    webm: "video/webm",
    mov: "video/quicktime",
    m4v: "video/mp4",
    mp3: "audio/mpeg",
    wav: "audio/wav",
    ogg: "audio/ogg",
    m4a: "audio/mp4",
    weba: "audio/webm",
};

/** 浏览器拖放或导入的文件缺少 MIME 类型（空字符串或 application/octet-stream）时，按常见扩展名补全。 */
export function normalizeMediaFile(file: File): File {
    const type = file.type.trim().toLowerCase();
    if (type && type !== "application/octet-stream") return file;
    const extension = file.name.match(/\.([^.]+)$/)?.[1]?.toLowerCase();
    const inferred = extension ? MEDIA_MIME_BY_EXTENSION[extension] : undefined;
    return inferred ? new File([file], file.name, { type: inferred, lastModified: file.lastModified }) : file;
}

export function hasNodeMedia(node: ReadonlyCanvasNode) {
    return Boolean(node.metadata?.storageKey || node.metadata?.content);
}

/**
 * 本地模型结果使用同源素材地址，保存到画布时复用已有文件。
 */
export function storedAssetFromUrl(url: string) {
    const match = /^\/api\/assets\/(images|media)\/([^/?#]+)$/.exec(url);
    return match ? { collection: match[1] as "images" | "media", key: decodeURIComponent(match[2]) } : undefined;
}
