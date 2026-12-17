# Ripple

在 Obsidian 中浏览笔记链接。按标题、标签或路径筛选，切换视图时保留选区和筛选条件。

[English](README.md) · [下载 0.2.0](https://github.com/styayur/ripple/releases/tag/0.2.0)

![Ripple 在 Obsidian 1.14.5 中的工作区](docs/screenshots/workspace-dark.png)

## 手动安装

需要桌面版 Obsidian 1.14.5 或更新版本。实际宿主验证仅覆盖 Windows 11 上的 1.14.5，未验证其他系统或移动端。

1. 下载 `main.js`、`manifest.json` 和 `styles.css`，放到库配置目录下的 `plugins/ripple-graph-filter/`。默认配置目录为 `.obsidian`。
2. 重新加载并在社区插件中启用 **Ripple Graph Workspace**。
3. 点击波浪图标或执行 **Ripple Graph Workspace: Open graph workspace**。

## 浏览和筛选

输入 `tag:systems` 或 `Graph -path:Archive`，提高阈值以隐藏相关度较低的笔记。在 **Node details** 查看[评分依据](docs/SCORING.md)，用 **Clear filters** 恢复全图。单击打开笔记，按住 Ctrl 单击只选中节点。

- Frontier 可拖动并固定节点。
- Dense 在网格中浏览密集图谱。
- Cluster 按链接和文件夹对笔记分组。
- Galaxy 可在三维空间旋转和缩放，需要 WebGL 2。

## 数据和限制

最多索引 50,000 篇 Markdown 笔记。正文索引默认关闭，可在 **Index options → Include note text** 开启，每篇最多读取 32,768 个字符，合计最多 800 万字符。索引、正文和查询保留在内存中，视图、相机和固定位置随工作区保存。插件不发起网络请求，也不修改笔记。

请用合成笔记报告问题，勿上传私人库。详见[验证记录](docs/VALIDATION.md)、[MPL-2.0 许可](LICENSE)和[第三方声明](THIRD_PARTY_NOTICES.md)。
