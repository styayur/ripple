# Security Policy

## Supported versions

Security fixes target the current `main` branch and the latest published Ripple release.

## Report privately

Use GitHub private vulnerability reporting:

https://github.com/styayur/ripple/security/advisories/new

Do not attach real vault notes, frontmatter, tags, Canvas files, paths, screenshots containing private content, or other users' plugin settings.

## Security-sensitive areas

Relevant reports include unexpected network activity, remote code loading, bundle compromise, unsafe Obsidian API use, body-index overreach, graph/renderer crashes that corrupt workspace state, and accidental writes to user notes or other plugins' settings.

## Data boundary

The workbench has no accounts, telemetry, advertising, remote models or CDN dependencies. The Web host serves public application files and may receive ordinary HTTP request metadata. The static cache never includes selected documents. Chrome packages all scripts and has only the sidePanel permission. The reader uses text nodes and allowlisted elements with inert remote links. Imported Markdown cannot provide executable code. See [import limits](docs/MARKDOWN.md).

The local browser profile holds full copies of selected documents, including excluded sources. Body scoring is optional and bounded. Backups include plaintext Markdown. Delete a document or workspace to remove its local copy. Other exported backups and independently imported copies remain under your control. IndexedDB and Cache Storage are origin-scoped, so sites under the same GitHub Pages origin share a trust boundary. For sensitive sources, use the extension or a dedicated trusted origin. This is local storage without application-level encryption.

The compatibility plugin reads official metadata and optionally bounded content. Obsidian's own update and network behavior is outside Ripple.

网页只请求公开应用资源，文档保留在本地。浏览器存储按来源隔离，同一 GitHub Pages 来源的不同路径共享安全边界。敏感文档宜使用扩展或独立可信来源。备份包含明文，排除路径不会删除原文，删除本地副本不会移除已导出的备份。

No security-response SLA or dedicated security email is promised.
