# Ripple — Spatial Intelligence for Markdown

用 Ripple 把本地文档整理成一张可交互的图谱。沿链接查找相关文档，查看每条搜索结果的评分依据，在图谱旁阅读原文。文档留在你的设备上。

[打开工作台](https://styayur.github.io/ripple/) · [English](README.md) · [下载 0.4.1](https://github.com/styayur/ripple/releases/tag/0.4.1)

![Ripple 工作台中的海洋示例、已选文档及有向关联](docs/screenshots/web-zh-0.3.png)

## 快速开始

1. 进入[工作台](https://styayur.github.io/ripple/)，点击**浏览示例**。使用自己的文档时，新建工作区，拖入文档或 ZIP。也可以选择**导入 → 本地目录**，以只读方式关联目录。断开目录后，已导入的副本仍会保留。要移除副本，请删除相应文档或工作区。
2. 在示例中搜索 `tag:coast`，提高**相关度**缩小范围。试试 `+tag:coast +title:"Tidal pools"`。**常用查询**可保存条件，也能检查断链和重名。按回车定位结果，检查评分后点击**阅读**。
3. 按住 Ctrl 选中两篇文档，查看**最短路径**。在 Frontier 中拖动并固定节点，切换模式时保留选区。
4. 点击 Ripple 旁的工作区名称，重命名、切换、备份或删除工作区。同一浏览器配置会恢复上次的工作区。按 **Ctrl+K** 打开命令面板。

## 安装 Chrome 扩展

下载 [ripple-chrome-0.4.1.zip](https://github.com/styayur/ripple/releases/download/0.4.1/ripple-chrome-0.4.1.zip)，解压到固定目录。打开 `chrome://extensions`，开启开发者模式，点击**加载已解压的扩展程序**，选择包含 `manifest.json` 的目录。工具栏图标打开完整工作台，侧边栏可按路径搜索。本版采用手动分发。[安装和升级指南](docs/CHROME.md)

## 格式与视图

支持 UTF-8 Markdown、TXT、静态 HTML 文本、基础 PDF 文本层、YAML 文档头、相对链接、WikiLink、标题锚点、表格与删除线。在**图谱设置**中开启正文索引或排除指定路径。[格式说明](docs/MARKDOWN.md) · [评分规则](docs/SCORING.md)

| 视图     | 用途                             |
| -------- | -------------------------------- |
| Frontier | 二维力导向布局，可拖动和固定节点 |
| Dense    | 网格布局，适合浏览大量文档       |
| Cluster  | 探索社区和跨组关联               |
| Galaxy   | 使用 WebGL 2 旋转和浏览三维图谱  |

## 本地数据与限制

只读访问主动选择的文件，在 IndexedDB 中保留文档副本和视图状态。不会修改原件或上传文档，无账号、遥测和外部模型。Web 版缓存静态文件以供离线使用，扩展的存储独立。升级到 0.4.1 前请先备份并关闭旧标签页。旧版无法直接打开升级后的数据库。跨端迁移可导出 JSON 备份，内含原文及 PDF 提取文本，请妥善保管。同源应用可访问浏览器存储。[隐私与安全](SECURITY.md)

最多 50,000 篇文档，每篇 2 MiB，合计 64 MiB。可手动刷新目录或启用回到页面时检查，授权失效后请重新关联。完整扫描会移除已消失文件的本地副本。无系统级监听和 OCR，不支持加密及复杂编码 PDF。大图限制标签和绘制的边数。Galaxy 需要 WebGL 2，采用确定性三维布局。搜索按关键词评分。推断关系可选，并显示依据。[Core API](docs/INTEROP.md) 提供确定性的本地文本匹配，未内置训练模型。0.4.1 的 Obsidian 验证仅覆盖 SDK 和模拟宿主。[兼容指南](docs/OBSIDIAN.md)

[使用指南](docs/WEB.md) · [架构](docs/ARCHITECTURE.md) · [性能](docs/PERFORMANCE.md) · [验证](docs/VALIDATION.md) · [更新记录](CHANGELOG.md) · [贡献指南](CONTRIBUTING.md) · [私密报告漏洞](SECURITY.md)

[MPL-2.0](LICENSE) · [第三方声明](THIRD_PARTY_NOTICES.md)
