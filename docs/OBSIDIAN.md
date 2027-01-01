# Obsidian compatibility · 兼容宿主

**0.4.1 real Obsidian host — OUT_OF_SCOPE.** The compatibility build targets desktop 1.14.5+ using the official API. The [0.2.0 host record](evidence/obsidian-v0.2.json) concerns the earlier build only. Validation for this release covers TypeScript, bundle contracts, pure tests and an SDK mock with real browser rendering.

Download main.js, manifest.json and styles.css from the [numeric 0.4.1 release](https://github.com/styayur/ripple/releases/tag/0.4.1). Copy them to `<vault>/<configDir>/plugins/ripple-graph-filter/`. Reload, enable **Ripple Graph Workspace** and run **Open graph workspace**. Existing plugin ID, view type and commands are unchanged. A 0.1 preview leaf opens as a workspace. The host retains cameras and pinned positions through its workspace serializer.

Obsidian continues to resolve vault links and supply metadata. The optional local body cache is bounded. No other community plugin is required. To analyze the same Markdown independently, explicitly import a copy into the workbench. Web does not read host settings. No community directory listing or mobile compatibility is claimed.

**Ripple 0.4.1 未在真实的 Obsidian 客户端中验收。** 兼容包面向 Obsidian 桌面版 1.14.5 及以上版本。0.2.0 的宿主测试仅适用于当时的构建。 保留插件 ID、命令、视图和原有工作区序列化方式。安装时将上述三个文件放入库配置目录下的 `plugins/ripple-graph-filter/`，重新加载并启用插件。若要迁移至独立工作台，请主动导入 Markdown 副本。不会自动读取库或迁移宿主私有配置。
