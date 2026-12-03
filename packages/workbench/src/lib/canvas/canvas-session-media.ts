import { modelAssetUrl, type ModelAsset } from "@infinite-canvas/shared/model-http";
import { loadImageMeta, uploadImage, type UploadedImage } from "@workbench/services/image-storage";

/** 上传图片得到可写入节点的图片信息；本地内容保存为新键，已保存的图片复用原键。 */
export async function prepareImage(input: string | Blob, signal: AbortSignal, asset?: ModelAsset): Promise<Omit<UploadedImage, "url"> & { url?: string }> {
    if (typeof input === "string" && asset?.collection === "images" && asset.bytes !== undefined && modelAssetUrl(asset) === input) {
        const size = await loadImageMeta(input, { signal });
        if (!size) throw new Error("读取图片失败");
        return { storageKey: asset.key, ...size, bytes: asset.bytes, mimeType: asset.mimeType };
    }
    const { url, ...image } = await uploadImage(input, { signal });
    if (!url.startsWith("blob:")) return { ...image, url };
    URL.revokeObjectURL(url);
    return image;
}
