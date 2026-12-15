import { packager } from "@electron/packager";
import { execFileSync } from "node:child_process";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const pkg = JSON.parse(await readFile(new URL("package.json", import.meta.url), "utf8"));
const temporary = await mkdtemp(join(tmpdir(), "infinite-canvas-desktop-"));
try {
    const require = createRequire(import.meta.url);
    const cliRequire = createRequire(require.resolve("@basketikun/infinite-canvas/package.json"));
    const pnpm = await import(pathToFileURL(join(dirname(cliRequire.resolve("pnpm/package.json")), "native-binary.mjs")).href);
    await cp(new URL("main.mjs", import.meta.url), join(temporary, "main.mjs"));
    await writeFile(join(temporary, "package.json"), JSON.stringify({ name: "infinite-canvas", productName: pkg.productName, version: pkg.version, type: "module", main: "main.mjs" }));
    await packager({
        dir: temporary, out: fileURLToPath(new URL("dist/", import.meta.url)), name: "InfiniteCanvas",
        appBundleId: "com.infinitecanvas.desktop", electronVersion: pkg.devDependencies.electron,
        asar: false, prune: false, overwrite: true,
        afterCopy: [async ({ buildPath }) => {
            execFileSync(pnpm.resolveInstalledBinary(), ["--filter", "@basketikun/infinite-canvas", "deploy", "--legacy", "--prod", "--ignore-scripts", join(buildPath, "cli")], {
                cwd: fileURLToPath(new URL("../../", import.meta.url)), stdio: "inherit",
            });
            // pnpm v12 deploy 在 Windows 上会留下无读权限的 .enabled 哨兵文件（.pnpm/<pkg>/node_modules 内），
            // 属 build 锁 ACL，chmod 改不动；此处用 icacls 授 Everyone 完全控制，保证后续 Compress/Copy 遍历可用。
            if (process.platform === "win32") {
                const fix = join(buildPath, "cli", "node_modules", ".pnpm");
                if (existsSync(fix)) try { execFileSync("icacls", [fix, "/grant", "Everyone:(OI)(CI)F", "/T", "/C", "/Q"], { stdio: "ignore" }); } catch { /* 尽力而为 */ }
            }
        }],
    });
} finally {
    await rm(temporary, { recursive: true, force: true });
}
