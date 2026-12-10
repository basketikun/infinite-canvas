/** 随网页工作台一起打包、默认启用的官方节点插件。 */
export const OFFICIAL_NODE_PLUGIN_IDS = ["multi-format-renderer", "panorama", "sticky-note"] as const;

export function isOfficialNodePlugin(id: string) {
    return (OFFICIAL_NODE_PLUGIN_IDS as readonly string[]).includes(id);
}

/** 用户保存过启用状态则沿用，否则官方节点插件默认启用。 */
export function officialPluginEnabled(id: string, saved?: Record<string, boolean> | null) {
    if (saved && Object.prototype.hasOwnProperty.call(saved, id)) return saved[id]!;
    return isOfficialNodePlugin(id);
}
