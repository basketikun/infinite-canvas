import { ModelExecutionError } from "@infinite-canvas/shared/model-http";
import { getPluginErrorMessage, PluginError } from "@infinite-canvas/shared/plugins";

export type SanitizeDebugOptions = {
    maxDepth?: number;
    maxArrayLength?: number;
    maxObjectKeys?: number;
    maxStringLength?: number;
};

export type SerializedDebugError = {
    name: string;
    message: string;
    code?: string;
    status?: number;
    detail?: string;
    stack?: string;
    request?: { method?: string; url?: string };
    response?: unknown;
    cause?: SerializedDebugError;
};

export type ErrorDebugReportInput = {
    timestamp?: string;
    appVersion?: string;
    node?: {
        id: string;
        type: string;
        title?: string;
        slotId?: string;
        status?: string;
        displayedError?: string;
        prompt?: string;
        metadata?: Record<string, unknown>;
    };
    operation?: {
        pluginId?: string;
        commandId?: string;
        action?: string;
        input?: unknown;
    };
    model?: {
        kind?: string;
        model?: string;
        channelId?: string;
        channelName?: string;
        groupId?: string;
        groupName?: string;
        scriptId?: string;
        durationMs?: number;
        request?: unknown;
    };
    error?: unknown;
    upstream?: unknown[];
    extra?: Record<string, unknown>;
};

const DEFAULT_OPTIONS: Required<SanitizeDebugOptions> = {
    maxDepth: 8,
    maxArrayLength: 30,
    maxObjectKeys: 50,
    maxStringLength: 4000,
};

const SENSITIVE_KEY_RE =
    /^(?:(?:proxy[-_])?authorization|x-(?:[a-z0-9-]+-)?(?:api[-_]?key|auth[-_]?token|access[-_]?token|security[-_]?token|session[-_]?token|token|secret|signature|credential)|(?:api|access|secret(?:[-_]?access)?|private)[-_]?key(?:[-_]?id)?|(?:access|refresh|id|auth|bearer|session|security)[-_]?token|token|client[-_]?secret|secret|password|passwd|pwd|set[-_]?cookie|cookie|credentials?|session[-_]?id|key)$/i;

const BASE64_KEY_RE =
    /^(?:b64_json|b64|base64|(?:image|audio|video|mask|file)[-_]?base64)$/i;

const INLINE_DATA_PARENT_RE = /^inline[-_]?data$/i;

const DATA_URL_RE = /data:([a-zA-Z0-9.+/-]*)(?:;[^;,\s]*)*;base64,([A-Za-z0-9+/=_-]+)/gi;

const URL_CREDENTIALS_RE = /\b([a-zA-Z][a-zA-Z0-9+.-]*:\/\/)([^/?#\s:@"'<>]*):([^/?#\s@"'<>]+)@/g;

const AUTH_SCHEME_RE = /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{6,}/gi;

const QUERY_SECRET_RE =
    /([?&])(api[-_]?key|key|access[-_]?token|refresh[-_]?token|token|secret|password|passwd|pwd|auth|sig|signature|x-amz-signature|x-amz-credential|x-amz-security-token|x-goog-api-key|x-api-key)=([^&#\s"'<>]+)/gi;

const INLINE_API_KEY_RE = /\b(sk-(?:proj-|ant-)?|AIza)[A-Za-z0-9_-]{16,}\b/g;

const HEADER_SECRET_LINE_RE =
    /(^|\n)(\s*(?:(?:proxy-)?authorization|set-cookie|cookie|x-(?:[a-z0-9-]+-)?(?:api[-_]?key|auth[-_]?token|access[-_]?token|security[-_]?token|session[-_]?token|token|secret|signature|credential))\s*:\s*)([^\r\n]+)/gi;

const BASE64_CHARS_RE = /^[A-Za-z0-9+/_-]+={0,2}$/;

const RAW_BASE64_MIN_LENGTH = 256;
const DATA_FIELD_BASE64_MIN_LENGTH = 64;

function formatApproxSize(base64Length: number): string {
    const approxBytes = Math.floor((base64Length * 3) / 4);
    if (approxBytes < 1024) return `~${approxBytes}B`;
    if (approxBytes < 1024 * 1024) return `~${Math.max(1, Math.round(approxBytes / 1024))}KB`;
    return `~${(approxBytes / (1024 * 1024)).toFixed(1)}MB`;
}

function formatByteSize(bytes: number): string {
    if (bytes < 1024) return `${bytes}B`;
    if (bytes < 1024 * 1024) return `~${Math.max(1, Math.round(bytes / 1024))}KB`;
    return `~${(bytes / (1024 * 1024)).toFixed(1)}MB`;
}

function formatBase64Placeholder(length: number): string {
    return `[base64 omitted, ${formatApproxSize(length)}, ${length} chars]`;
}

function isLikelyBase64(value: string, minLength: number): string | null {
    const trimmed = value.trim();
    if (!trimmed || /^https?:\/\//i.test(trimmed)) return null;
    // Strip standard MIME base64 line breaks only if the string has no spaces/tabs.
    if (/[ \t]/.test(trimmed)) return null;
    const compact = trimmed.replace(/[\r\n]+/g, "");
    if (compact.length < minLength) return null;
    if (!BASE64_CHARS_RE.test(compact)) return null;
    // Avoid mistaking long URL paths, slugs, or repeated characters for base64.
    if (compact.startsWith("/")) return null;
    const hasUpper = /[A-Z]/.test(compact);
    const hasLower = /[a-z]/.test(compact);
    const hasDigit = /[0-9]/.test(compact);
    const hasBase64Punct = /[+/=]/.test(compact);
    const classes = Number(hasUpper) + Number(hasLower) + Number(hasDigit) + Number(hasBase64Punct);
    if (classes < 2) return null;
    return compact;
}

export function omitBase64InString(value: string): string {
    if (!value) return value;
    const replacedDataUrls = value.replace(DATA_URL_RE, (_match, mime: string, payload: string) => {
        const mimePart = mime || "application/octet-stream";
        return `data:${mimePart};base64,[omitted, ${formatApproxSize(payload.length)}, ${payload.length} chars]`;
    });
    if (replacedDataUrls !== value) return replacedDataUrls;
    const compact = isLikelyBase64(value, RAW_BASE64_MIN_LENGTH);
    if (compact) return formatBase64Placeholder(compact.length);
    return value;
}

export function redactSecretsInString(value: string): string {
    if (!value) return value;
    return value
        .replace(URL_CREDENTIALS_RE, "$1***:***@")
        .replace(AUTH_SCHEME_RE, "$1 ***")
        .replace(QUERY_SECRET_RE, "$1$2=***")
        .replace(INLINE_API_KEY_RE, (_match, prefix: string) => `${prefix}***`)
        .replace(HEADER_SECRET_LINE_RE, "$1$2***");
}

function truncateString(value: string, maxLength: number): string {
    if (value.length <= maxLength) return value;
    return `${value.slice(0, maxLength)}... [truncated, total ${value.length} chars]`;
}

function sanitizeString(value: string, key: string | undefined, parentKey: string | undefined, maxLength: number): string {
    if (key && SENSITIVE_KEY_RE.test(key)) return "***";
    if (key && BASE64_KEY_RE.test(key) && value.length > 0) {
        if (/^data:/i.test(value)) return omitBase64InString(value);
        const compact = value.replace(/\s+/g, "");
        return formatBase64Placeholder(compact.length);
    }
    if (key && key.toLowerCase() === "data" && value.length > 0) {
        if (parentKey && INLINE_DATA_PARENT_RE.test(parentKey)) {
            const compact = value.replace(/\s+/g, "");
            return formatBase64Placeholder(compact.length);
        }
        const compact = isLikelyBase64(value, DATA_FIELD_BASE64_MIN_LENGTH);
        if (compact) return formatBase64Placeholder(compact.length);
    }
    const withoutBase64 = omitBase64InString(value);
    const redacted = redactSecretsInString(withoutBase64);
    return truncateString(redacted, maxLength);
}

function isSensitiveKey(key: string): boolean {
    return SENSITIVE_KEY_RE.test(key);
}

function readAxiosLikeMeta(error: Error): {
    status?: number;
    request?: { method?: string; url?: string };
    response?: unknown;
} {
    const record = error as unknown as Record<string, unknown>;
    const response = record.response && typeof record.response === "object"
        ? (record.response as Record<string, unknown>)
        : undefined;
    const config = record.config && typeof record.config === "object"
        ? (record.config as Record<string, unknown>)
        : undefined;
    const status = typeof response?.status === "number"
        ? response.status
        : typeof record.status === "number"
            ? record.status
            : undefined;
    const request = config && (typeof config.method === "string" || typeof config.url === "string")
        ? {
              ...(typeof config.method === "string" ? { method: config.method.toUpperCase() } : {}),
              ...(typeof config.url === "string" ? { url: config.url } : {}),
          }
        : undefined;
    const responsePayload = response
        ? {
              ...(typeof response.status === "number" ? { status: response.status } : {}),
              ...(typeof response.statusText === "string" && response.statusText ? { statusText: response.statusText } : {}),
              ...(response.data !== undefined ? { data: response.data } : {}),
          }
        : undefined;
    return { status, request, response: responsePayload };
}

function serializeError(
    error: Error,
    depth: number,
    options: Required<SanitizeDebugOptions>,
    ancestors: WeakSet<object>,
): SerializedDebugError {
    const record = error as unknown as Record<string, unknown>;
    const ctorName = error.constructor?.name;
    const name = error.name && error.name !== "Error" ? error.name : ctorName || "Error";
    const meta = readAxiosLikeMeta(error);
    const serialized: SerializedDebugError = {
        name,
        message: sanitizeString(error.message || "", undefined, undefined, options.maxStringLength),
    };
    if (typeof record.code === "string" && record.code) serialized.code = record.code;
    if (meta.status !== undefined) serialized.status = meta.status;
    if (typeof record.detail === "string" && record.detail && record.detail !== error.message) {
        serialized.detail = sanitizeString(record.detail, undefined, undefined, options.maxStringLength);
    }
    if (meta.request) {
        serialized.request = sanitizeNode(meta.request, undefined, undefined, depth + 1, options, ancestors) as {
            method?: string;
            url?: string;
        };
    }
    if (meta.response !== undefined) {
        serialized.response = sanitizeNode(meta.response, "response", undefined, depth + 1, options, ancestors);
    }
    if (typeof error.stack === "string" && error.stack) {
        serialized.stack = sanitizeString(error.stack, "stack", undefined, options.maxStringLength);
    }
    const cause = record.cause;
    if (cause !== undefined && depth < options.maxDepth) {
        if (cause instanceof Error) {
            if (!ancestors.has(cause)) {
                ancestors.add(cause);
                try {
                    serialized.cause = serializeError(cause, depth + 1, options, ancestors);
                } finally {
                    ancestors.delete(cause);
                }
            }
        } else {
            const sanitizedCause = sanitizeNode(cause, "cause", undefined, depth + 1, options, ancestors);
            serialized.cause = {
                name: typeof cause === "object" && cause !== null ? "CauseObject" : typeof cause,
                message: typeof sanitizedCause === "string" ? sanitizedCause : JSON.stringify(sanitizedCause),
            };
        }
    }
    return serialized;
}

function sanitizeNode(
    value: unknown,
    key: string | undefined,
    parentKey: string | undefined,
    depth: number,
    options: Required<SanitizeDebugOptions>,
    ancestors: WeakSet<object>,
): unknown {
    if (key && isSensitiveKey(key)) {
        if (value === undefined || value === null || value === "") return value;
        return "***";
    }
    if (value === null || value === undefined || typeof value === "boolean" || typeof value === "number") {
        return value;
    }
    if (typeof value === "string") {
        return sanitizeString(value, key, parentKey, options.maxStringLength);
    }
    if (typeof value === "bigint") {
        return value.toString();
    }
    if (typeof value === "function" || typeof value === "symbol") {
        return `[${typeof value}]`;
    }
    if (value instanceof Date) {
        return Number.isNaN(value.getTime()) ? "Invalid Date" : value.toISOString();
    }
    if (typeof URL !== "undefined" && value instanceof URL) {
        return sanitizeString(value.toString(), key, parentKey, options.maxStringLength);
    }
    if (typeof Blob !== "undefined" && value instanceof Blob) {
        return `[Blob ${value.type || "unknown"}, ${formatByteSize(value.size)}]`;
    }
    if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) {
        return `[Binary, ${formatByteSize(value.byteLength)}]`;
    }
    if (typeof value !== "object") {
        return String(value);
    }
    if (ancestors.has(value)) {
        return "[Circular]";
    }
    if (depth >= options.maxDepth) {
        return "[MaxDepthExceeded]";
    }
    ancestors.add(value);
    try {
        if (value instanceof Error) {
            return serializeError(value, depth, options, ancestors);
        }
        if (typeof FormData !== "undefined" && value instanceof FormData) {
            const fields: Record<string, unknown> = {};
            let count = 0;
            for (const [entryKey, entryValue] of value.entries()) {
                if (count >= options.maxObjectKeys) {
                    fields.__omittedFields__ = "more FormData entries omitted";
                    break;
                }
                const sanitized = sanitizeNode(entryValue, entryKey, key, depth + 1, options, ancestors);
                fields[entryKey] = entryKey in fields ? [fields[entryKey], sanitized].flat() : sanitized;
                count += 1;
            }
            return fields;
        }
        if (value instanceof Set) {
            const items = [...value];
            return sanitizeNode(items, key, parentKey, depth, options, ancestors);
        }
        if (value instanceof Map) {
            const entries = Object.fromEntries([...value.entries()].map(([k, v]) => [String(k), v]));
            return sanitizeNode(entries, key, parentKey, depth, options, ancestors);
        }
        if (Array.isArray(value)) {
            const limit = Math.min(value.length, options.maxArrayLength);
            const items: unknown[] = [];
            for (let i = 0; i < limit; i += 1) {
                items.push(sanitizeNode(value[i], undefined, key, depth + 1, options, ancestors));
            }
            if (value.length > limit) {
                items.push(`[... ${value.length - limit} more items omitted]`);
            }
            return items;
        }
        const entries = Object.entries(value as Record<string, unknown>);
        const result: Record<string, unknown> = {};
        const limit = Math.min(entries.length, options.maxObjectKeys);
        for (let i = 0; i < limit; i += 1) {
            const [childKey, childValue] = entries[i];
            if (childValue === undefined) continue;
            result[childKey] = sanitizeNode(childValue, childKey, key, depth + 1, options, ancestors);
        }
        if (entries.length > limit) {
            result.__omittedKeys__ = entries.length - limit;
        }
        return result;
    } finally {
        ancestors.delete(value);
    }
}

export function sanitizeDebugValue<T = unknown>(value: T, options?: SanitizeDebugOptions): unknown {
    const resolved: Required<SanitizeDebugOptions> = { ...DEFAULT_OPTIONS, ...options };
    return sanitizeNode(value, undefined, undefined, 0, resolved, new WeakSet());
}

function stripEmpty<T extends Record<string, unknown>>(obj: T): Record<string, unknown> | undefined {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(obj)) {
        if (value === undefined || value === null || value === "") continue;
        if (Array.isArray(value) && value.length === 0) continue;
        if (typeof value === "object" && !Array.isArray(value) && Object.keys(value as Record<string, unknown>).length === 0) continue;
        out[key] = value;
    }
    return Object.keys(out).length ? out : undefined;
}

export function formatErrorDebugReport(input: ErrorDebugReportInput, options?: SanitizeDebugOptions): string {
    const report: Record<string, unknown> = {
        timestamp: input.timestamp ?? new Date().toISOString(),
    };
    if (input.appVersion) report.appVersion = input.appVersion;
    if (input.node) {
        const nodeSection = stripEmpty(input.node as unknown as Record<string, unknown>);
        if (nodeSection) report.node = nodeSection;
    }
    if (input.operation) {
        const operationSection = stripEmpty(input.operation as unknown as Record<string, unknown>);
        if (operationSection) report.operation = operationSection;
    }
    if (input.model) {
        const modelSection = stripEmpty(input.model as unknown as Record<string, unknown>);
        if (modelSection) report.model = modelSection;
    }
    if (input.error !== undefined) {
        report.error = input.error;
    }
    if (input.upstream?.length) {
        report.upstream = input.upstream;
    }
    if (input.extra) {
        const extraSection = stripEmpty(input.extra);
        if (extraSection) report.extra = extraSection;
    }
    const sanitized = sanitizeDebugValue(report, options);
    return JSON.stringify(sanitized, null, 2);
}

/**
 * 面向用户的命令/节点错误文案：
 * - 直接返回 ModelExecutionError 的可读错误说明；
 * - 保留非 PLUGIN_OPERATION_FAILED 的明确 PluginError 业务文案；
 * - 对通用 PLUGIN_OPERATION_FAILED 沿 cause 链解包 ModelExecutionError 或明确 PluginError，
 *   不向用户泄露任意内部 Error 文案，兜底回退到 getPluginErrorMessage。
 */
export function getCommandErrorMessage(error: unknown): string {
    if (error instanceof ModelExecutionError && error.message) return error.message;
    if (error instanceof PluginError && error.code !== "PLUGIN_OPERATION_FAILED") {
        return getPluginErrorMessage(error);
    }
    let current: unknown = error instanceof Error ? (error as { cause?: unknown }).cause : undefined;
    const seen = new Set<unknown>([error]);
    for (let depth = 0; depth < 6 && current && typeof current === "object"; depth += 1) {
        if (seen.has(current)) break;
        seen.add(current);
        if (current instanceof ModelExecutionError && current.message) return current.message;
        if (current instanceof PluginError && current.code !== "PLUGIN_OPERATION_FAILED") {
            return getPluginErrorMessage(current);
        }
        current = (current as { cause?: unknown }).cause;
    }
    return getPluginErrorMessage(error);
}
