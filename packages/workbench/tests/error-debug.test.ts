import assert from "node:assert/strict";
import { test } from "node:test";
import { ModelExecutionError } from "@infinite-canvas/shared/model-http";
import { PluginError } from "@infinite-canvas/shared/plugins";
import { CanvasNodeType, type CanvasNodeData } from "@infinite-canvas/shared/canvas/schema/canvas";
import {
    formatErrorDebugReport,
    getCommandErrorMessage,
    omitBase64InString,
    redactSecretsInString,
    sanitizeDebugValue,
} from "../src/lib/error-debug";
import {
    attachErrorDebugContext,
    buildNodeErrorDebugText,
    clearNodeErrorDebug,
    getNodeErrorDebug,
    recordNodeErrorDebug,
    resetNodeErrorDebugStore,
} from "../src/lib/canvas/node-error-debug";

const SAMPLE_BASE64_400 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAA".repeat(5);

test("Data URL 与已知 base64 字段按大小和长度省略，保留 MIME 信息", () => {
    const pngDataUrl = `data:image/png;base64,${SAMPLE_BASE64_400}`;
    const omittedUrl = omitBase64InString(pngDataUrl);
    assert.match(omittedUrl, /^data:image\/png;base64,\[omitted, ~\d+(?:B|KB|MB), 400 chars\]$/);

    const embedded = `Request failed for payload: "${pngDataUrl}" with status 429`;
    const omittedEmbedded = omitBase64InString(embedded);
    assert.ok(omittedEmbedded.includes("data:image/png;base64,[omitted,"));
    assert.ok(omittedEmbedded.includes("with status 429"));
    assert.equal(omittedEmbedded.includes("iVBORw0KGgo"), false);

    const sanitized = sanitizeDebugValue({
        b64_json: SAMPLE_BASE64_400,
        base64: SAMPLE_BASE64_400,
        imageBase64: SAMPLE_BASE64_400,
        image_base64: SAMPLE_BASE64_400,
        inlineData: { mimeType: "image/jpeg", data: "QUJDREVGR0hJSktMTU5PUFFSU1RVVldYWVo=" },
        inline_data: { mime_type: "image/webp", data: "QUJDREVGR0hJSktMTU5PUFFSU1RVVldYWVo=" },
        data: SAMPLE_BASE64_400,
        plainData: "short-note",
    }) as Record<string, unknown>;

    for (const field of ["b64_json", "base64", "imageBase64", "image_base64", "data"]) {
        assert.match(String(sanitized[field]), /^\[base64 omitted, ~\d+(?:B|KB|MB), 400 chars\]$/);
    }
    assert.match(String((sanitized.inlineData as Record<string, unknown>).data), /^\[base64 omitted,/);
    assert.match(String((sanitized.inline_data as Record<string, unknown>).data), /^\[base64 omitted,/);
    assert.equal(sanitized.plainData, "short-note");
});

test("超长疑似 base64 字符串被省略，普通短 ID、URL 与自然语言不被误伤", () => {
    const rawBlob = SAMPLE_BASE64_400;
    assert.match(omitBase64InString(rawBlob), /^\[base64 omitted, ~\d+(?:B|KB|MB), 400 chars\]$/);

    const shortId = "node_aBcDeFgHiJ0123456789";
    const uuid = "550e8400-e29b-41d4-a716-446655440000";
    const normalUrl = "https://api.example.com/v1beta/models/gemini-2.5-flash-image:generateContent";
    const normalText = "Please retry later. The upstream image service is temporarily overloaded.";

    assert.equal(omitBase64InString(shortId), shortId);
    assert.equal(omitBase64InString(uuid), uuid);
    assert.equal(omitBase64InString(normalUrl), normalUrl);
    assert.equal(omitBase64InString(normalText), normalText);
});

test("敏感字段与内联凭据全部脱敏，不误伤 storageKey 等非敏感键", () => {
    const sanitized = sanitizeDebugValue({
        authorization: "Bearer sk-secret-1234567890abcdef",
        apiKey: "sk-proj-1234567890abcdefghijklmnop",
        api_key: "secret-key",
        "x-goog-api-key": "AIzaSyD-1234567890abcdefghijklmno",
        token: "tok_abc123456789",
        access_token: "acc_abc123456789",
        secret: "my-secret",
        password: "my-password",
        cookie: "session=xyz",
        storageKey: "img:1234567890abcdef",
        url: "https://generativelanguage.googleapis.com/v1beta/models/test?key=AIzaSyD1234567890abcdefg&alt=sse",
    }) as Record<string, unknown>;

    for (const key of ["authorization", "apiKey", "api_key", "x-goog-api-key", "token", "access_token", "secret", "password", "cookie"]) {
        assert.equal(sanitized[key], "***");
    }
    assert.equal(sanitized.storageKey, "img:1234567890abcdef");
    assert.equal(
        sanitized.url,
        "https://generativelanguage.googleapis.com/v1beta/models/test?key=***&alt=sse",
    );

    const inline = redactSecretsInString(
        "Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig\nkey=sk-proj-1234567890abcdefghij\nAIzaSyD1234567890abcdefghijklm",
    );
    assert.equal(inline.includes("eyJhbGci"), false);
    assert.equal(inline.includes("1234567890abcdefghij"), false);
    assert.equal(inline.includes("AIzaSyD1234567890"), false);
    assert.ok(inline.includes("sk-proj-***"));
    assert.ok(inline.includes("AIza***"));
});

test("循环引用、过深嵌套、超大数组、过多字段与超长文本均安全截断", () => {
    const cyclic: Record<string, unknown> = { name: "root" };
    cyclic.self = cyclic;

    const deep = { a: { b: { c: { d: { e: "leaf" } } } } };
    const bigArray = Array.from({ length: 10 }, (_, i) => i);
    const bigObject = Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`k${i}`, i]));
    const longText = "error detail ".repeat(50);

    const sanitized = sanitizeDebugValue(
        { cyclic, deep, bigArray, bigObject, longText },
        { maxDepth: 4, maxArrayLength: 3, maxObjectKeys: 5, maxStringLength: 40 },
    ) as Record<string, unknown>;

    assert.equal((sanitized.cyclic as Record<string, unknown>).self, "[Circular]");
    assert.equal(
        (((sanitized.deep as Record<string, unknown>).a as Record<string, unknown>).b as Record<string, unknown>).c,
        "[MaxDepthExceeded]",
    );
    assert.deepEqual(sanitized.bigArray, [0, 1, 2, "[... 7 more items omitted]"]);
    assert.equal((sanitized.bigObject as Record<string, unknown>).__omittedKeys__, 3);
    assert.match(String(sanitized.longText), /\.\.\. \[truncated, total \d+ chars\]$/);
});

test("错误报告正确序列化 Error/cause 链并脱敏上游响应", () => {
    const upstreamError = new ModelExecutionError("MODEL_LIMITED", "Please retry later.");
    const wrapped = new PluginError("PLUGIN_OPERATION_FAILED", { cause: upstreamError });

    const jsonText = formatErrorDebugReport({
        timestamp: "2026-12-24T12:00:00.000Z",
        appVersion: "1.1.0",
        node: { id: "node-1", type: "image", title: "图片", status: "error", displayedError: wrapped.message },
        operation: { pluginId: "builtin", commandId: "builtin:node-retry" },
        model: { kind: "image", model: "gemini-2.5-flash-image", channelName: "主渠道" },
        error: wrapped,
        upstream: [
            {
                method: "POST",
                url: "https://api.example.com/v1beta/models/test:generateContent?key=AIzaSyD1234567890abcdefghijk",
                headers: { "x-goog-api-key": "AIzaSyD1234567890abcdefghijk", "Content-Type": "application/json" },
                body: { parts: [{ inlineData: { mimeType: "image/png", data: SAMPLE_BASE64_400 } }] },
                status: 429,
                response: { error: { message: "Please retry later." } },
            },
        ],
    });

    const parsed = JSON.parse(jsonText) as Record<string, unknown>;
    assert.equal(parsed.timestamp, "2026-12-24T12:00:00.000Z");
    assert.equal(parsed.appVersion, "1.1.0");
    assert.equal((parsed.error as Record<string, unknown>).code, "PLUGIN_OPERATION_FAILED");
    assert.equal(((parsed.error as Record<string, unknown>).cause as Record<string, unknown>).code, "MODEL_LIMITED");
    assert.equal(((parsed.error as Record<string, unknown>).cause as Record<string, unknown>).message, "Please retry later.");
    assert.equal(jsonText.includes("AIzaSyD1234567890"), false);
    assert.equal(jsonText.includes("iVBORw0KGgo"), false);
    assert.ok(jsonText.includes("[base64 omitted,"));
});

test("节点错误上下文保留真实模型报错，不被后续通用 PLUGIN_OPERATION_FAILED 覆盖", () => {
    resetNodeErrorDebugStore();
    const rootError = new ModelExecutionError("MODEL_BUSY", "Please retry later.");
    attachErrorDebugContext(rootError, {
        kind: "image",
        model: "gemini-2.5-flash-image",
        scriptId: "gemini-image",
        channelName: "中转渠道",
        groupName: "生图分组",
        durationMs: 1420,
        upstream: [
            {
                method: "POST",
                url: "https://relay.example.com/v1beta/models/gemini-2.5-flash-image:generateContent",
                status: 503,
                response: { error: { message: "Please retry later." } },
            },
        ],
    });

    recordNodeErrorDebug({
        projectId: "proj-1",
        nodeId: "node-img-1",
        pluginId: "builtin",
        commandId: "builtin:node-generate",
        action: "generate-image-edit",
        displayedError: "Please retry later.",
        error: rootError,
        request: { mode: "image", prompt: "把背景换成雪山", referenceCount: 2 },
    });

    // 模拟 handleGenerateNode 抛出通用 PluginError("PLUGIN_OPERATION_FAILED") 后外层 catch 再次上报
    recordNodeErrorDebug({
        projectId: "proj-1",
        nodeId: "node-img-1",
        pluginId: "builtin",
        commandId: "builtin:node-generate",
        action: "command",
        displayedError: "插件操作未完成，请重试或联系插件作者。",
        error: new PluginError("PLUGIN_OPERATION_FAILED"),
    });

    const node: CanvasNodeData = {
        id: "node-img-1",
        type: CanvasNodeType.Image,
        title: "图片",
        position: { x: 0, y: 0 },
        width: 300,
        height: 400,
        metadata: {
            status: "error",
            errorDetails: "插件操作未完成，请重试或联系插件作者。",
            prompt: "把背景换成雪山",
            model: "gemini-2.5-flash-image",
            content: `data:image/png;base64,${SAMPLE_BASE64_400}`,
        },
    };

    const output = buildNodeErrorDebugText(node, { projectId: "proj-1" });
    const parsed = JSON.parse(output) as Record<string, unknown>;

    assert.equal((parsed.operation as Record<string, unknown>).commandId, "builtin:node-generate");
    assert.equal((parsed.model as Record<string, unknown>).channelName, "中转渠道");
    assert.equal((parsed.error as Record<string, unknown>).code, "MODEL_BUSY");
    assert.equal((parsed.error as Record<string, unknown>).message, "Please retry later.");
    assert.equal(((parsed.upstream as Array<Record<string, unknown>>)[0]).status, 503);
    assert.equal(output.includes("iVBORw0KGgo"), false);

    // 清除后仍可基于节点 metadata 兜底生成脱敏报告
    clearNodeErrorDebug("proj-1", "node-img-1");
    const fallbackOutput = buildNodeErrorDebugText(node, { projectId: "proj-1" });
    const fallbackParsed = JSON.parse(fallbackOutput) as Record<string, unknown>;
    assert.equal((fallbackParsed.node as Record<string, unknown>).id, "node-img-1");
    assert.equal((fallbackParsed.error as Record<string, unknown>).message, "插件操作未完成，请重试或联系插件作者。");
    assert.equal(fallbackOutput.includes("iVBORw0KGgo"), false);
});

test("ModelExecutionError 具有明确 name，且 getCommandErrorMessage 安全解包 cause 链", () => {
    const modelError = new ModelExecutionError("MODEL_LIMITED", "Please retry later.");
    assert.equal(modelError.name, "ModelExecutionError");
    assert.equal(getCommandErrorMessage(modelError), "Please retry later.");

    // 单层与多层 PLUGIN_OPERATION_FAILED 包装均能解包出真实模型报错
    const wrappedOnce = new PluginError("PLUGIN_OPERATION_FAILED", { cause: modelError });
    const wrappedTwice = new PluginError("PLUGIN_OPERATION_FAILED", { cause: wrappedOnce });
    assert.equal(getCommandErrorMessage(wrappedOnce), "Please retry later.");
    assert.equal(getCommandErrorMessage(wrappedTwice), "Please retry later.");

    // 明确的插件生命周期错误优先保留自身文案，不被 cause 覆盖
    const scopedError = new PluginError("PLUGIN_PROJECT_CHANGED", { cause: modelError });
    assert.equal(getCommandErrorMessage(scopedError), "画布已切换，当前操作已取消。");

    // 任意内部私有 Error 包装进 PLUGIN_OPERATION_FAILED 时不向用户泄露内部详情
    const privateError = new PluginError("PLUGIN_OPERATION_FAILED", { cause: new Error("private-validation") });
    assert.equal(getCommandErrorMessage(privateError), "插件操作未完成，请重试或联系插件作者。");

    // 纯通用错误与循环 cause 均安全兜底
    const cyclic = new PluginError("PLUGIN_OPERATION_FAILED");
    (cyclic as { cause?: unknown }).cause = cyclic;
    assert.equal(getCommandErrorMessage(cyclic), "插件操作未完成，请重试或联系插件作者。");
});

test("代理 URL 账密与常见自定义密钥头脱敏，不误伤邮箱与非敏感键", () => {
    const redacted = redactSecretsInString([
        "proxy=http://alice:s3cr3t@proxy.local:8080/path",
        "socks=socks5://user1:pass1@127.0.0.1:1080",
        "email=alice@example.com",
        "query=https://example.com:8080?email=alice@example.com",
        "x-auth-token: auth-secret-1",
        "x-access-token: access-secret-2",
        "x-amz-security-token: amz-sec-3",
        "x-amz-signature: amz-sig-4",
        "x-amz-credential: amz-cred-5",
        "x-custom-api-key: custom-key-6",
        "x-request-id: req-keep-me",
    ].join("\n"));

    assert.ok(redacted.includes("proxy=http://***:***@proxy.local:8080/path"));
    assert.ok(redacted.includes("socks=socks5://***:***@127.0.0.1:1080"));
    assert.ok(redacted.includes("email=alice@example.com"));
    assert.ok(redacted.includes("query=https://example.com:8080?email=alice@example.com"));
    assert.ok(redacted.includes("x-auth-token: ***"));
    assert.ok(redacted.includes("x-access-token: ***"));
    assert.ok(redacted.includes("x-amz-security-token: ***"));
    assert.ok(redacted.includes("x-amz-signature: ***"));
    assert.ok(redacted.includes("x-amz-credential: ***"));
    assert.ok(redacted.includes("x-custom-api-key: ***"));
    assert.ok(redacted.includes("x-request-id: req-keep-me"));
    for (const leaked of ["s3cr3t", "pass1", "auth-secret-1", "access-secret-2", "amz-sec-3", "amz-sig-4", "amz-cred-5", "custom-key-6"]) {
        assert.equal(redacted.includes(leaked), false);
    }

    const sanitized = sanitizeDebugValue({
        "x-auth-token": "t1",
        "x-access-token": "t2",
        "x-amz-security-token": "t3",
        "x-amz-signature": "t4",
        "x-amz-credential": "t5",
        "x-custom-api-key": "t6",
        accessKey: "ak-secret",
        sessionToken: "st-secret",
        storageKey: "img:keep-storage-key",
        promptTokens: 128,
        max_tokens: 4096,
    }) as Record<string, unknown>;

    for (const key of [
        "x-auth-token",
        "x-access-token",
        "x-amz-security-token",
        "x-amz-signature",
        "x-amz-credential",
        "x-custom-api-key",
        "accessKey",
        "sessionToken",
    ]) {
        assert.equal(sanitized[key], "***");
    }
    assert.equal(sanitized.storageKey, "img:keep-storage-key");
    assert.equal(sanitized.promptTokens, 128);
    assert.equal(sanitized.max_tokens, 4096);
});

test("跨项目查询不串错，无 projectId 时仍可兜底", () => {
    resetNodeErrorDebugStore();
    recordNodeErrorDebug({
        projectId: "proj-a",
        nodeId: "shared-node",
        action: "generate-image",
        error: new ModelExecutionError("MODEL_BUSY", "proj-a busy"),
    });

    assert.equal(getNodeErrorDebug("proj-a", "shared-node")?.projectId, "proj-a");
    assert.equal(getNodeErrorDebug("proj-b", "shared-node"), undefined);
    assert.equal(getNodeErrorDebug(undefined, "shared-node")?.projectId, "proj-a");
});

test("带 cause 的 PLUGIN_OPERATION_FAILED 不覆盖原错，跨节点与无关命令不污染源节点，清理单槽位可同步清节点级旧错", () => {
    resetNodeErrorDebugStore();
    const rootError = new ModelExecutionError("MODEL_LIMITED", "rate limited");

    // 1. 带 cause === existing.error 的外层 PLUGIN_OPERATION_FAILED 保留顶层原错
    recordNodeErrorDebug({
        projectId: "proj-1",
        nodeId: "node-1",
        pluginId: "builtin",
        commandId: "builtin:node-generate",
        action: "generate-image",
        displayedError: "rate limited",
        error: rootError,
    });
    recordNodeErrorDebug({
        projectId: "proj-1",
        nodeId: "node-1",
        pluginId: "builtin",
        commandId: "builtin:node-generate",
        action: "command",
        input: { nodeId: "node-1", mode: "image", prompt: "cat" },
        error: new PluginError("PLUGIN_OPERATION_FAILED", { cause: rootError }),
    });
    const kept = getNodeErrorDebug("proj-1", "node-1");
    assert.equal(kept?.error, rootError);
    assert.equal(kept?.action, "generate-image");
    assert.deepEqual(kept?.input, { nodeId: "node-1", mode: "image", prompt: "cat" });

    // 2. 跨节点归因：错误已记在目标节点上时，外层 command 不得污染源节点
    const crossError = new ModelExecutionError("MODEL_BUSY", "target busy");
    recordNodeErrorDebug({
        projectId: "proj-1",
        nodeId: "node-target",
        pluginId: "builtin",
        commandId: "builtin:node-generate",
        action: "generate-image",
        error: crossError,
    });
    recordNodeErrorDebug({
        projectId: "proj-1",
        nodeId: "node-source",
        pluginId: "builtin",
        commandId: "builtin:node-generate",
        action: "command",
        error: new PluginError("PLUGIN_OPERATION_FAILED", { cause: crossError }),
    });
    assert.equal(getNodeErrorDebug("proj-1", "node-source"), undefined);
    assert.equal(getNodeErrorDebug("proj-1", "node-target")?.error, crossError);

    // 3. 超过 10s 后无关命令失败不抹除节点已有生成错误
    const realNow = Date.now;
    try {
        const later = realNow() + 20_000;
        Date.now = () => later;
        recordNodeErrorDebug({
            projectId: "proj-1",
            nodeId: "node-1",
            pluginId: "other-plugin",
            commandId: "other-plugin:inspect",
            action: "command",
            error: new Error("unrelated inspect failure"),
        });
    } finally {
        Date.now = realNow;
    }
    assert.equal(getNodeErrorDebug("proj-1", "node-1")?.error, rootError);

    // 4. 批次单槽位恢复时可清槽位与节点级旧错，同时保留其他失败槽位
    recordNodeErrorDebug({ projectId: "proj-1", nodeId: "node-batch", action: "generate-image", error: new Error("all failed") });
    recordNodeErrorDebug({ projectId: "proj-1", nodeId: "node-batch", slotId: "slot-1", action: "generate-image", error: new Error("slot 1 failed") });
    recordNodeErrorDebug({ projectId: "proj-1", nodeId: "node-batch", slotId: "slot-2", action: "generate-image", error: new Error("slot 2 failed") });

    clearNodeErrorDebug("proj-1", "node-batch", "slot-1", { clearNodeLevel: true });
    assert.equal(getNodeErrorDebug("proj-1", "node-batch"), undefined);
    assert.equal(getNodeErrorDebug("proj-1", "node-batch", "slot-1"), undefined);
    assert.equal((getNodeErrorDebug("proj-1", "node-batch", "slot-2")?.error as Error | undefined)?.message, "slot 2 failed");
});
