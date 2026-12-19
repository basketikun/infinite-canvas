import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";

const pendingFiles = new Map<string, Promise<void>>();

/** Windows 上读取句柄会阻止替换，同一路径的读取与写入必须共用队列。 */
async function withFile<T>(file: string, operation: () => Promise<T>): Promise<T> {
    const absolute = path.resolve(file);
    const key = process.platform === "win32" ? absolute.toLowerCase() : absolute;
    const result = (pendingFiles.get(key) ?? Promise.resolve()).then(operation);
    const settled = result.then(() => {}, () => {});
    pendingFiles.set(key, settled);
    try { return await result; }
    finally { if (pendingFiles.get(key) === settled) pendingFiles.delete(key); }
}

export function readDiskText(file: string) {
    return withFile(file, () => readFile(file, "utf8"));
}

export async function readDiskJson<T>(file: string): Promise<T | null> {
    try { return JSON.parse(await readDiskText(file)); }
    catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return null; throw error; }
}

export function writeDiskJson(file: string, value: unknown) {
    return withFile(file, async () => {
        await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
        const temporary = `${file}.${randomUUID()}.tmp`;
        try {
            await writeFile(temporary, JSON.stringify(value, null, 2), { mode: 0o600 });
            await rename(temporary, file);
        } finally { await rm(temporary, { force: true }); }
    });
}
