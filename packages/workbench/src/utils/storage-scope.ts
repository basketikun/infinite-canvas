/** 纯 Web 登录后按用户区分浏览器存储；必须在加载任何读写存储的模块之前设置，未设置时沿用原名称。 */
let storageScope = "";

export function setStorageScope(scope: string) {
    storageScope = scope;
}

export function scopedStorageName(name: string) {
    return storageScope ? `${name}-${storageScope}` : name;
}
