// 把已构建的官方节点插件清单写成工作台可在生产环境读取的 plugins/index.json。
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const pluginsDir = join(root, "../packages/workbench/public/plugins");
const official = new Set(["multi-format-renderer", "panorama", "sticky-note"]);
const packages = [];

for (const name of readdirSync(pluginsDir, { withFileTypes: true })) {
    if (!name.isDirectory() || !official.has(name.name)) continue;
    const pointer = join(pluginsDir, name.name, "development.json");
    try {
        packages.push(JSON.parse(readFileSync(pointer, "utf8")));
    } catch (error) {
        throw new Error(`缺少 ${pointer}，请先构建官方节点插件。`, { cause: error });
    }
}

if (packages.length !== official.size) {
    const found = new Set(packages.map((item) => item.package?.infiniteCanvas?.id));
    const missing = [...official].filter((id) => !found.has(id));
    throw new Error(`官方节点插件清单不完整，缺少：${missing.join("、")}`);
}

packages.sort((a, b) => a.package.infiniteCanvas.id.localeCompare(b.package.infiniteCanvas.id));
writeFileSync(join(pluginsDir, "index.json"), `${JSON.stringify(packages)}\n`);
console.log(`wrote ${packages.length} official plugins to plugins/index.json`);
