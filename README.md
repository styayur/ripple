# Ripple — Spatial Intelligence for Markdown

Ripple is a local-first knowledge browser. Turn a folder of documents into an interactive map. Follow a link, see why a note matches your search and read it alongside the graph. Your documents stay on your device.

[Open Ripple](https://styayur.github.io/ripple/) · [简体中文](README.zh-CN.md) · [Download 0.4.1](https://github.com/styayur/ripple/releases/tag/0.4.1)

![Ripple Web showing the Ocean atlas, a selected reef note, directed links and related documents](docs/screenshots/web-0.3.png)

## Start exploring

1. Open the [workbench](https://styayur.github.io/ripple/) and choose **Explore sample**. To use your own collection, start a new workspace and drop documents or a ZIP. Use **Import → Local folders** to connect a read-only source. Disconnecting a folder keeps imported copies. To remove them, delete the documents or the workspace.
2. Search for `tag:coast` in the sample. Raise **Relevance** to narrow the graph. Try `+tag:coast +title:"Tidal pools"`. Use **Saved searches** for favorites, broken links or duplicate names. Press Enter to locate a result. Inspect the score and choose **Read** for the text.
3. Ctrl-click two documents and choose **Shortest path**. Drag a Frontier node to pin it. Switch modes without losing the selection.
4. Open the workspace menu beside Ripple to rename, switch, back up or delete. The same browser profile restores your last workspace. **Ctrl+K** opens commands.

## Install the Chrome extension

Download [ripple-chrome-0.4.1.zip](https://github.com/styayur/ripple/releases/download/0.4.1/ripple-chrome-0.4.1.zip), extract it to a permanent folder and open `chrome://extensions`. Enable Developer mode, choose **Load unpacked** and select the folder containing `manifest.json`. The toolbar opens the full workbench. Search paths in the side panel. This is a manual distribution. [Installation and updates](docs/CHROME.md).

## Formats and views

UTF-8 Markdown, TXT, inert HTML, basic PDF text layers, YAML frontmatter, relative links, WikiLinks, heading anchors, tables and strikethrough are supported. Open **Graph settings** to index body text or exclude paths. [Format details](docs/MARKDOWN.md) · [Scoring](docs/SCORING.md)

| View     | Use it for                                                 |
| -------- | ---------------------------------------------------------- |
| Frontier | Explore a force-directed map, move nodes and pin landmarks |
| Dense    | Scan large collections on a compact grid                   |
| Cluster  | Explore communities and links across groups                |
| Galaxy   | Orbit a 3D graph using WebGL 2                             |

## Local data and limits

The workbench reads files you choose. It stores local copies and view state in IndexedDB. It never edits originals or sends document data to a server. No accounts, analytics or external models. The Web app caches its static files for offline use. The extension has separate storage. Export a backup and close older tabs before the 0.4.1 storage upgrade. Older builds cannot open an upgraded database. Transfer a workspace by exporting its JSON backup, which includes source text and extracted PDF text. Other apps on the same origin can access browser storage. Keep backups private. [Privacy and security](SECURITY.md).

Up to 50,000 documents, 2 MiB each, 64 MiB combined. Refresh folders manually or opt into checks on focus. Reconnect if permission expires. A completed scan removes missing local copies. There is no OS watcher, OCR or support for encrypted and complex PDF encodings. Large graphs limit labels and drawn links. Galaxy requires WebGL 2 and uses a deterministic 3D layout. Search ranks keywords. Optional inferred connections show their evidence. The [Core API](docs/INTEROP.md) includes a local text matching provider without a trained model. The 0.4.1 Obsidian checks cover SDK and mock hosts only. [Compatibility guide](docs/OBSIDIAN.md)

[User guide](docs/WEB.md) · [Architecture](docs/ARCHITECTURE.md) · [Performance](docs/PERFORMANCE.md) · [Validation](docs/VALIDATION.md) · [Changelog](CHANGELOG.md) · [Contributing](CONTRIBUTING.md) · [Report vulnerabilities privately](SECURITY.md)

[MPL-2.0](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.md)
