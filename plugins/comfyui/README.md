# ComfyUI 工作流

导入 ComfyUI 导出的 API 格式 JSON，在本机运行工作流并把输出图片添加到画布。使用说明见 [GUIDE.md](./GUIDE.md)，插件开发约定见 [插件开发文档](../../apps/docs/content/docs/development/plugin-development.mdx)。

## 本地开发

在仓库根目录执行 `pnpm install`，然后运行 `pnpm --dir plugins/comfyui dev` 持续构建，在画布「设置 → 插件」启用后按需重新加载。
