# Web workbench · 使用指南

[Open Ripple](https://styayur.github.io/ripple/). **Explore sample** opens the bundled Ocean atlas in a new workspace. The first online visit caches the static shell. Reload offline after caching completes. Installation is available through a supporting browser's install menu. Before upgrading, export a [workspace backup](WORKSPACE.md) and close older tabs. For self-hosting, extract the [0.4.1 Web ZIP](https://github.com/styayur/ripple/releases/download/0.4.1/ripple-web-0.4.1.zip) and serve its directory over HTTPS or localhost.

1. **Import** or drop a folder, Markdown files or a ZIP. Cancel before commit to keep the prior collection. To keep collections separate choose **New workspace** first.
2. Press **/** for search and Enter to focus the highest-ranked match. Try `tag:coast`, `title:"Reef ecology"`, `path:Ocean` or `-path:Sky`. **Graph settings** includes optional body matching, path exclusions, link type, weight, color, language and theme.
3. Select a document in the list or canvas. The inspector shows score components, links, unresolved references and headings. **Read** switches between preview and source. Drag the separator or use left/right arrows on it. Ctrl/Cmd-click two documents to trace a shortest visible path.
4. Zoom with the wheel, + or −. Press 0 on the canvas to fit. Arrow keys pan in 2D and orbit in Galaxy. Drag Frontier nodes to pin. In Galaxy drag to orbit and right-drag to pan.
5. **Ctrl/Cmd K** opens commands. **Ctrl/Cmd S** saves. Use the workspace menu for a portable backup. The information dialog shows estimated origin usage and quota where available. In memory-only mode export before closing. Clearing browser data removes workspaces.

**Import → Local folders** binds a read-only source. Use distinct root names. Refresh or reselect it in that menu. An optional focus check scans the folder when the page regains focus. A complete scan removes local copies of missing members. Disconnect keeps copies. Browsers without directory handles require a new selection. No OS-level file watcher is installed.

Use **Saved searches** in Documents or Commands. Try +tag:coast +title:"Tidal pools", link:Reef, is:broken, is:duplicate and is:orphan. In Graph settings expand **Inferred relations and weights**. Text similarity requires body indexing. Inspect a connection to see its origin. Use **Export graph** for document JSON or source CSV with text. Import these into a separate workspace. Prefer backups for complete view state.

## 中文

升级前请先导出[工作区备份](WORKSPACE.md)并关闭旧标签页。自行部署时，解压 [0.4.1 Web ZIP](https://github.com/styayur/ripple/releases/download/0.4.1/ripple-web-0.4.1.zip)，通过 HTTPS 或 localhost 提供服务。

打开[工作台](https://styayur.github.io/ripple/)，浏览内置海洋图集，或在工作区菜单新建工作区。首次联网并缓存完成后可离线重载。支持安装的浏览器可通过安装菜单添加应用。

- 选择导入文件、文件夹或 ZIP，或直接拖放。导入时可取消。通过**导入 → 本地目录**绑定根目录名不同的只读来源，手动刷新或启用回到页面时检查。完整扫描会移除已消失文件的本地副本。断开关联会保留副本。浏览器不支持目录句柄时请重新选择目录。无系统级文件监听。
- 在文档栏或命令面板打开**常用查询**。可筛选 is:broken、is:duplicate 或 is:orphan。图谱设置中展开推断关系与权重，文本相似度需开启正文索引。原文 JSON 和 CSV 可导入新工作区。
- 按 **/** 输入 `tag:coast` 或 `path:Ocean`，回车定位。检查器提供评分、关联、章节、链接诊断和原文。Ctrl 或 Cmd 多选两个节点，可查找当前可见图谱的最短路径。
- 图谱设置可更改语言、主题、着色、边的类型与权重、正文索引和排除路径。每行填写一条相对路径。拖动检查器边缘或聚焦分隔条后用方向键调整宽度。
- 鼠标滚轮缩放，画布中按 0 适应视图。Frontier 拖动固定节点，Galaxy 左键旋转、右键平移。按 **Ctrl/Cmd K** 查找命令，**Ctrl/Cmd S** 保存。
- 信息入口显示浏览器估算的站点存储量。工作区菜单可备份、恢复和删除。处于临时模式时，请在关闭前导出备份。

[Formats](MARKDOWN.md) · [Workspace](WORKSPACE.md) · [Limitations](PERFORMANCE.md)
