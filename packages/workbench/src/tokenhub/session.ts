import { setStorageScope } from "@workbench/utils/storage-scope";

import { getSub2ApiUser, Sub2ApiAuthError, TOKENHUB_LOGIN_URL } from "./sub2api";
import { useUserStore, type UserSession } from "./use-user-store";

const SESSION_STORAGE_KEY = "infinite-canvas:sub2api-session";
const AUTH_QUERY_KEYS = ["token", "user_id", "theme", "lang", "ui_mode", "src_host", "src_url"];

/**
 * 启动前校验 Tokenhub 登录：地址栏 token 优先，其次是本标签页保存的会话。
 * 校验通过后按用户设置存储范围，调用方必须在此之后再加载工作台；失败时跳转登录页并返回 false。
 */
export async function bootstrapSub2ApiSession() {
    try {
        const query = new URLSearchParams(location.search);
        const token = query.get("token")?.trim() || readStoredSession()?.token || "";
        const queryUserId = query.get("user_id");
        if (!token) {
            redirectToLogin();
            return false;
        }
        clearAuthQueryParams();
        const user = await getSub2ApiUser(token);
        if (queryUserId && Number(queryUserId) !== user.id) throw new Sub2ApiAuthError(200, "Sub2API user mismatch");
        if (["disabled", "banned", "deleted", "inactive"].includes((user.status || "").toLowerCase())) throw new Sub2ApiAuthError(403);
        const session: UserSession = { token, userId: user.id };
        sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
        setStorageScope(`u${user.id}`);
        useUserStore.getState().setSession(session, user);
        return true;
    } catch (error) {
        console.error("[tokenhub] session check failed", error);
        sessionStorage.removeItem(SESSION_STORAGE_KEY);
        redirectToLogin();
        return false;
    }
}

/** 退出只清除登录会话；浏览器数据按用户隔离保存，下次同一账户登录仍可使用。 */
export function logoutSub2Api() {
    sessionStorage.removeItem(SESSION_STORAGE_KEY);
    location.replace(TOKENHUB_LOGIN_URL);
}

function readStoredSession(): UserSession | null {
    try {
        const value = JSON.parse(sessionStorage.getItem(SESSION_STORAGE_KEY) || "null") as Partial<UserSession> | null;
        return value?.token && typeof value.userId === "number" ? { token: value.token, userId: value.userId } : null;
    } catch {
        return null;
    }
}

function clearAuthQueryParams() {
    const params = new URLSearchParams(location.search);
    AUTH_QUERY_KEYS.forEach((key) => params.delete(key));
    history.replaceState(null, "", `${location.pathname}${params.size ? `?${params}` : ""}${location.hash}`);
}

function redirectToLogin() {
    if (!location.href.startsWith(TOKENHUB_LOGIN_URL)) location.replace(TOKENHUB_LOGIN_URL);
}
