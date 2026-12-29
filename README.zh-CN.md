# Ripple — Spatial Intelligence for Markdown

把 Markdown 文档集合变成可探索的空间图谱。沿链接查找相关文档，查看每条搜索结果的评分依据，在图谱旁阅读原文。文档留在你的设备上。

[打开工作台](https://styayur.github.io/ripple/) · [English](README.md) · [下载 0.3.0](https://github.com/styayur/ripple/releases/tag/0.3.0)

![Ripple 工作台中的海洋示例、已选文档及有向关联](docs/screenshots/web-zh-0.3.png)

## 快速开始

1. 进入[工作台](https://styayur.github.io/ripple/)，点击**浏览示例**。使用自己的文档时，新建工作区，拖入文件夹、多个 Markdown 文件或 ZIP。
2. 在示例中搜索 `tag:coast`，提高**相关度**缩小范围。按回车定位结果，检查评分后点击**阅读**。
3. 按住 Ctrl 选中两篇文档，查看**最短路径**。在 Frontier 中拖动并固定节点，切换模式时保留选区。
4. 点击 Ripple 旁的工作区名称，重命名、切换、备份或删除工作区。同一浏览器配置会恢复上次的工作区。按 **Ctrl K** 打开命令面板。

## 安装 Chrome 扩展

下载 [ripple-chrome-0.3.0.zip](https://github.com/styayur/ripple/releases/download/0.3.0/ripple-chrome-0.3.0.zip)，解压到固定目录。打开 `chrome://extensions`，开启开发者模式，点击**加载已解压的扩展程序**，选择包含 `manifest.json` 的目录。工具栏图标打开完整工作台，侧边栏可按路径搜索。本版采用手动分发。[安装和升级指南](docs/CHROME.md)

## 格式与视图

支持 UTF-8 Markdown、YAML 文档头、相对链接、WikiLink、标题锚点、表格与删除线。在**图谱设置**中开启正文索引或排除指定路径。[格式说明](docs/MARKDOWN.md) · [评分规则](docs/SCORING.md)

| 视图     | 用途                             |
| -------- | -------------------------------- |
| Frontier | 二维力导向布局，可拖动和固定节点 |
| Dense    | 网格布局，适合浏览大量文档       |
| Cluster  | 探索社区和跨组关联               |
| Galaxy   | 使用 WebGL 2 旋转和浏览三维图谱  |

## 本地数据与限制

只读访问主动选择的文件，在 IndexedDB 中保留文档副本和视图状态。不会修改原件或上传文档，无账号、遥测和外部模型。Web 版缓存静态文件以供离线使用，扩展的存储独立。跨端迁移可导出 JSON 备份，内含完整原文，请妥善保管。[隐私与安全](SECURITY.md)

最多 50,000 篇文档，每篇 2 MiB，合计 64 MiB。重新导入即可更新同路径文件，新路径会创建新身份。不监视文件夹，也不索引附件。大图限制标签和绘制的边数。Galaxy 需要 WebGL 2，采用确定性三维布局。搜索按关键词评分。**0.3.0 的真实 Obsidian 客户端兼容性为 NOT TESTED**。[兼容指南](docs/OBSIDIAN.md)

[使用指南](docs/WEB.md) · [架构](docs/ARCHITECTURE.md) · [性能](docs/PERFORMANCE.md) · [验证](docs/VALIDATION.md) · [更新记录](CHANGELOG.md) · [贡献指南](CONTRIBUTING.md) · [私密报告漏洞](SECURITY.md)

[MPL-2.0](LICENSE) · [第三方声明](THIRD_PARTY_NOTICES.md)
