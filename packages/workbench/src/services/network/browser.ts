import { normalizeLocalProxyUrl, useConfigStore } from "@workbench/stores/use-config-store";
import type { NetworkAdapter } from "./runtime";
import { isTokenhubUrl, SUB2API_DEV_PROXY } from "@workbench/tokenhub/sub2api";

export function createBrowserNetwork(): NetworkAdapter {
    return {
        kind: "browser",
        url(url, mode) {
            // 开发模式把 Tokenhub 请求转到本地代理，生产环境直接访问。
            if (import.meta.env.DEV && isTokenhubUrl(url)) return `${SUB2API_DEV_PROXY}/${url.replace(/^https?:\/\/[^/]+\/?/, "")}`;
            const { proxyEnabled, proxyUrl } = useConfigStore.getState().config;
            if (!proxyEnabled || !/^https?:\/\//i.test(url)) return url;
            const base = normalizeLocalProxyUrl(proxyUrl);
            if (!base || url.startsWith(`${base}/`)) return url;
            return mode === "sync" ? `${base}/_sync/${encodeURIComponent(url)}` : `${base}/${url}`;
        },
    };
}
