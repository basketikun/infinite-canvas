import type { ModelChannel, ModelGroup } from "@infinite-canvas/shared/channels";

import { getSub2ApiKeys, isTokenhubUrl, SUB2API_BASE_URL, type Sub2ApiKey } from "./sub2api";

/** 把 Tokenhub 账户下的每个密钥建成一个分组，分组名用密钥名；已存在的密钥保留原分组和模型。 */
export function groupsFromTokenhubKeys(current: ModelGroup[], keys: Sub2ApiKey[]): ModelGroup[] {
    const existing = new Map(current.filter((group) => group.apiKey).map((group) => [group.apiKey, group]));
    return keys.map((key) => {
        const group = existing.get(key.key);
        return group ? { ...group, name: key.name } : { id: `tokenhub-${key.id}`, name: key.name, apiKey: key.key, hasApiKey: true, models: [] };
    });
}

/** 找到或创建 Tokenhub 渠道，并用账户密钥替换其分组。 */
export async function syncTokenhubChannel(channels: ModelChannel[], token: string): Promise<{ channels: ModelChannel[]; channelId: string; added: number }> {
    const keys = await getSub2ApiKeys(token);
    const index = channels.findIndex((channel) => isTokenhubUrl(channel.baseUrl));
    const channel = index >= 0 ? channels[index] : { id: "tokenhub", name: "Tokenhub", baseUrl: SUB2API_BASE_URL, groups: [] };
    const groups = groupsFromTokenhubKeys(channel.groups, keys);
    const next = { ...channel, name: channel.name || "Tokenhub", baseUrl: SUB2API_BASE_URL, groups };
    return {
        channels: index >= 0 ? channels.map((item, position) => position === index ? next : item) : [...channels, next],
        channelId: next.id,
        added: groups.filter((group) => !channel.groups.some((item) => item.id === group.id)).length,
    };
}
