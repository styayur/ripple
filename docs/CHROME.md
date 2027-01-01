# Chrome extension · 扩展安装

1. Download [ripple-chrome-0.4.1.zip](https://github.com/styayur/ripple/releases/download/0.4.1/ripple-chrome-0.4.1.zip) and compare its SHA-256 with [the release checksums](https://github.com/styayur/ripple/releases/download/0.4.1/SHA256SUMS.txt).
2. Extract into a permanent directory. Open `chrome://extensions` in a Chromium browser supporting unpacked MV3 extensions and side panels (manifest minimum 114). Enable **Developer mode** and choose **Load unpacked**. Select the folder containing manifest.json.
3. Pin Ripple and click the action to open its tab. Select Ripple in the browser side panel to search paths. The panel lists up to 100 matching paths. Select one to open that document in a new workbench tab. The registered panel uses the [sidePanel permission](https://developer.chrome.com/docs/extensions/reference/api/sidePanel). No host, browsing history, account or file URL permission is needed.
4. For an update, back up workspaces, close all Ripple tabs and the side panel, replace the contents of the same directory and reload. Moving the directory can change the extension ID. Uninstalling removes extension storage. Transfer to Web using [workspace JSON](WORKSPACE.md).

Manual package only. No Chrome Web Store approval or enterprise policy compatibility is claimed. All scripts and workers ship in the archive. The background worker retains no documents. See [validation scope](VALIDATION.md).

## 中文

下载并核对上方 Chrome ZIP 的 SHA-256。解压到固定目录，打开 `chrome://extensions`，开启开发者模式，选择**加载已解压的扩展程序**，指向包含 manifest.json 的目录。固定工具栏图标后点击打开工作台。在浏览器侧边栏中选择 Ripple，按路径检索当前工作区。侧边栏最多列出 100 个匹配路径。点击一项，在新标签页的工作台中打开该文档。扩展仅声明 sidePanel 权限，无需开启文件网址访问权限。

升级前导出工作区，关闭所有 Ripple 标签页和侧边栏，替换原目录内的文件后重新加载。移动目录可能改变扩展 ID，卸载会删除扩展数据。Web 与扩展之间使用工作区 JSON 迁移。此为手动分发包，未宣称 Chrome 商店上架。
