function generateRandomUUID(): `${string}-${string}-${string}-${string}-${string}` {
    const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0"));
    return `${hex.slice(0, 4).join("")}-${hex.slice(4, 6).join("")}-${hex.slice(6, 8).join("")}-${hex.slice(8, 10).join("")}-${hex.slice(10, 16).join("")}`;
}

/** 非安全上下文（如局域网 HTTP）缺少 crypto.randomUUID 时，用 crypto.getRandomValues 补齐 RFC 4122 v4 UUID。 */
export function ensureRandomUUID() {
    const target = globalThis.crypto;
    if (!target || typeof target.randomUUID === "function" || typeof target.getRandomValues !== "function") return;
    try {
        Object.defineProperty(target, "randomUUID", { value: generateRandomUUID, configurable: true, writable: true });
    } catch {
        Object.defineProperty(Object.getPrototypeOf(target), "randomUUID", { value: generateRandomUUID, configurable: true, writable: true });
    }
}

ensureRandomUUID();
