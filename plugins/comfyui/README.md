# ComfyUI 工作流

导入 ComfyUI 导出的 API 格式 JSON，在本机运行工作流，把输出图片显示在节点内并添加到画布。完整使用步骤与排查见 [GUIDE.md](./GUIDE.md)，插件开发约定见 [插件开发文档](../../apps/docs/content/docs/development/plugin-development.mdx)。

## 本地开发

在仓库根目录执行 `pnpm install`，然后运行 `pnpm --dir plugins/comfyui dev` 持续构建（同时写入开发工作台插件目录）；刷新工作台页面，在「设置 → 插件」启用后即可在画布添加节点。运行 `pnpm --dir plugins/comfyui test`、`pnpm --dir plugins/comfyui typecheck` 和 `pnpm --dir plugins/comfyui build` 分别执行测试、类型检查和打包前构建。
