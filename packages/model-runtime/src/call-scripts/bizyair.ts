import type { CallScript, ModelCapability } from "@infinite-canvas/shared/models";

/**
 * BizyAir call scripts（v8 统一版，源码内置）。
 *
 * 覆盖 ①Model-API task 式三端点族（t2i / i2i / video 四模式）＋ ②官方三步上传（免对象存储）：
 *   upload: GET /v1/upload/token → OSS PUT(AWS4+STS) → POST meta/v1/input_resource/commit
 *   注：commit 域是 meta.bizyair.ai（非 api），实测差异点。
 * 适配上游 docs.bizyair.ai（OpenAPI schema 公开），枚举差异由使用方按 schema 传参，脚本不写死映射。
 */

const UPLOAD_HELPER = `
async function toBizyairUrl(source, utils, apiKey, baseUrl) {
    if (/^https?:/.test(source)) return source;
    const blob = await utils.toBlob(source);
    const ext = (blob.type || '').includes('webp') ? '.webp' : (blob.type || '').includes('jpeg') ? '.jpg' : (blob.type || '').includes('mp4') ? '.mp4' : '.png';
    const name = 'ref-' + Date.now() + ext;
    const buf = new Uint8Array(await blob.arrayBuffer());
    const tok = await utils.http.get('/upload/token?file_name=' + encodeURIComponent(name) + '&file_type=inputs_temp');
    const t = tok && tok.data ? tok.data : tok;
    const file = t.file, st = t.storage;
    if (!file || !st) throw new Error('upload token failed: ' + JSON.stringify(tok).slice(0, 160));
    const raw = String(baseUrl || 'https://api.bizyair.ai'); const root = raw.endsWith('/') ? raw.slice(0, -1) : raw;
    if (root.includes('siliconflow')) throw new Error('请把 BizyAir 模型挂在 api.bizyair.ai 渠道');
    const crypto = await import('crypto');
    const sha = crypto.createHash('sha256').update(buf).digest('hex');
    const now = new Date();
    let amzdate = now.toISOString(); amzdate = amzdate.split(':').join('').split('-').join(''); const dot = amzdate.indexOf('.'); if (dot > 0) amzdate = amzdate.slice(0, dot) + 'Z';
    const datestamp = amzdate.slice(0, 8);
    let region = st.region || 'oss-us-east-1'; if (region.startsWith('oss-')) region = region.slice(5);
    const headers = { 'x-amz-content-sha256': sha, 'x-amz-date': amzdate, 'x-amz-security-token': file.security_token };
    const ch = Object.keys(headers).sort().map(function (k) { return k + ':' + headers[k] + '\\n'; }).join('');
    const sh = Object.keys(headers).sort().join(';');
    const creq = 'PUT\\n/' + file.object_key + '\\n\\n' + ch + '\\n' + sh + '\\n' + sha;
    const scope = datestamp + '/' + region + '/s3/aws4_request';
    const cth = crypto.createHash('sha256').update(creq).digest('hex');
    const s2 = 'AWS4-HMAC-SHA256\\n' + amzdate + '\\n' + scope + '\\n' + cth;
    function rs(ky, m) { return crypto.createHmac('sha256', ky).update(m).digest(); }
    let kk = rs(Buffer.from('AWS4' + file.access_key_secret), datestamp);
    kk = rs(kk, region); kk = rs(kk, 's3'); kk = rs(kk, 'aws4_request');
    const sig = crypto.createHmac('sha256', kk).update(s2).digest('hex');
    const auth = 'AWS4-HMAC-SHA256 Credential=' + file.access_key_id + '/' + scope + ', SignedHeaders=' + sh + ', Signature=' + sig;
    const put = await fetch('https://' + st.bucket + '.' + st.endpoint + '/' + file.object_key, { method: 'PUT', headers: Object.assign({ Authorization: auth }, headers), body: buf });
    if (!put.ok) throw new Error('OSS put failed ' + put.status + ': ' + (await put.text()).slice(0, 140));
    const cm = await fetch('https://meta.bizyair.ai/v1/input_resource/commit', { method: 'POST', headers: { Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json' }, body: JSON.stringify({ name: name, object_key: file.object_key }) });
    if (!cm.ok) throw new Error('commit failed ' + cm.status + ': ' + (await cm.text()).slice(0, 120));
    return t.access_url;
}
async function bizyairTask(request, extract, utils) {
    for (let i = 0; i < 200; i++) {
        const res = await request();
        const out = extract(res);
        if (out) return out;
        await utils.sleep(3000);
    }
    throw new Error('BizyAir 轮询超时（10 分钟）');
}
`;

const I2I_SOURCE = `
${UPLOAD_HELPER}
async function main(params) {
    const { model, prompt, images, options, utils, apiKey, baseUrl } = params;
    if (!images || !images.length) throw new Error('图生图模型需要先挂参考图');
    const o = options || {};
    const urls = [];
    for (const img of images.slice(0, 1)) urls.push(await toBizyairUrl(img, utils, apiKey, baseUrl));
    const body = { prompt: prompt || '', image_urls: urls };
    if (o.seed !== undefined && o.seed !== null) body.seed = Number(o.seed);
    if (o.size) body.image_size = o.size;
    const created = await utils.http.post('/modelzoo/tasks/openapi/' + String(model), body);
    const rid = created && created.data ? created.data.request_id : created && created.request_id;
    if (!rid) throw new Error('BizyAir API request failed: ' + JSON.stringify(created).slice(0, 180));
    const done = await bizyairTask(
        () => utils.http.get('/modelzoo/tasks/openapi/' + rid),
        (res) => {
            const dd = res && res.data ? res.data : res;
            if (dd && (dd.status === 'Failed' || dd.status === 'Canceled')) throw new Error('任务失败: ' + JSON.stringify(dd).slice(0, 180));
            if (dd && dd.status === 'Success') return dd;
            return null;
        },
        utils);
    const outs = (done && done.outputs) || {};
    const list = Array.isArray(outs) ? outs.map(function (x) { return typeof x === 'string' ? x : x && x.object_url; }) : outs.images;
    if (!list || !list.length) throw new Error('无输出: ' + JSON.stringify(done).slice(0, 180));
    return list.filter(Boolean);
}`;

const T2I_SOURCE = `
${UPLOAD_HELPER}
async function main(params) {
    const { model, prompt, images, options, utils, apiKey, baseUrl } = params;
    const o = options || {};
    const raw = String(model);
    const slug = raw.split('/').length >= 3 ? raw : raw + '/text-to-image';
    if (images && images.length) throw new Error('该模型是文生图；参考图请改用 image-to-image 类模型');
    const px = o.size || '1024x1024';
    const body = { prompt, image_size: px };
    if (o.quality && o.quality !== 'auto') body.quality = String(o.quality);
    if (o.count > 1) body.batch_size = Number(o.count);
    if (o.seed !== undefined && o.seed !== null) body.seed = Number(o.seed);
    const created = await utils.http.post('/modelzoo/tasks/openapi/' + slug, body);
    const rid = created && created.data ? created.data.request_id : created && created.request_id;
    if (!rid) throw new Error('BizyAir API request failed: ' + JSON.stringify(created).slice(0, 180));
    const done = await bizyairTask(
        () => utils.http.get('/modelzoo/tasks/openapi/' + rid),
        (res) => {
            const dd = res && res.data ? res.data : res;
            if (dd && (dd.status === 'Failed' || dd.status === 'Canceled')) throw new Error('任务失败: ' + JSON.stringify(dd).slice(0, 180));
            if (dd && dd.status === 'Success') return dd;
            return null;
        },
        utils);
    const outs = (done && done.outputs) || {};
    const list = Array.isArray(outs) ? outs.map(function (x) { return typeof x === 'string' ? x : x && x.object_url; }) : outs.images;
    if (!list || !list.length) throw new Error('无输出: ' + JSON.stringify(done).slice(0, 180));
    return list.filter(Boolean);
}`;

const VIDEO_SOURCE = `
${UPLOAD_HELPER}
async function main(params) {
    const { model, prompt, images, videos, audios, taskId, options, utils, apiKey, baseUrl } = params;
    const o = options || {};
    const slug = String(model);
    const tail = slug.split('/').pop();
    const collect = async (list, cap) => {
        const out = [];
        for (const item of (list || []).slice(0, cap)) out.push(await toBizyairUrl(item, utils, apiKey, baseUrl));
        return out;
    };
    if (!taskId) {
        const body = { prompt: prompt || '' };
        body.duration = Math.max(5, Math.min(15, Number(o.seconds) || 6));
        if (o.resolution) body.resolution = String(o.resolution);
        else if (o.size) body.resolution = String(o.size);
        if (o.ratio && o.ratio !== 'auto') body.aspect_ratio = String(o.ratio);
        if (tail === 'reference-to-video') {
            const ri = await collect(images, 9); const rv = await collect(videos, 3); const ra = await collect(audios, 3);
            if (ri.length) body.ref_images = ri; if (rv.length) body.ref_videos = rv; if (ra.length) body.ref_audios = ra;
        } else if (tail === 'flf-to-video') {
            const fi = await collect(images.slice(0, 1), 1); const li = images && images.length > 1 ? await collect([images[images.length - 1]], 1) : [];
            if (fi.length) body.first_frame_url = fi[0]; if (li.length) body.last_frame_url = li[0];
        } else if (tail === 'image-to-video') {
            const ii = await collect(images, 1);
            if (!ii.length) throw new Error('图生视频需要先挂参考图');
            body.image_urls = ii; if (o.ratio && o.ratio !== 'auto') body.aspect_ratio = String(o.ratio);
        }
        const created = await utils.http.post('/modelzoo/tasks/openapi/' + slug, body);
        const rid = created && created.data ? created.data.request_id : created && created.request_id;
        if (!rid) throw new Error('BizyAir API request failed: ' + JSON.stringify(created).slice(0, 180));
        return { id: rid };
    }
    return await bizyairTask(
        () => utils.http.get('/modelzoo/tasks/openapi/' + taskId),
        (res) => {
            const dd = res && res.data ? res.data : res;
            if (dd && (dd.status === 'Failed' || dd.status === 'Canceled')) return { status: 'failed' };
            if (dd && dd.status === 'Success') {
                const outs = dd.outputs || {};
                const url = (outs.videos || (Array.isArray(outs) ? outs.map(function (x) { return x && x.object_url; }) : outs.images) || [])[0]
                    || (Array.isArray(outs) ? outs[0] && outs[0].object_url : undefined);
                return { status: 'completed', result: { url: url } };
            }
            return null;
        },
        utils);
}`;

function mk(id: string, name: string, description: string, capability: ModelCapability, source: string): CallScript {
    return { id, name, description, capability, source };
}

export const bizyairCallScripts: CallScript[] = [
    mk("bizyair-t2i", "BizyAir 文生图（Model API）", "POST /v1/modelzoo/tasks/openapi/<slug>；适用于 *-official|channel/-self-hosted 的 text-to-image 端点；分辨率/张数/seed 可透传", "image", T2I_SOURCE),
    mk("bizyair-i2i", "BizyAir 图生图（含官方上传）", "参考图经官方三步上传（token→OSS→meta commit）后以 image_urls 提交；适用 image-to-image 端点", "image", I2I_SOURCE),
    mk("bizyair-video", "BizyAir 视频（四模式）", "按 slug 尾段分流：t2v/i2v(image_urls)/flf(first·last_frame_url)/r2v(ref_images·videos·audios)", "video", VIDEO_SOURCE),
];
