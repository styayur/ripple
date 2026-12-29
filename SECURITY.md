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

## Continuity

A granted directory handle can give same-origin scripts continuing read access. Use a dedicated trusted origin, especially before enabling focus scans. Review site permissions, disconnect old sources and revoke access in browser settings. A disconnect preserves previously imported copies. Backup files and source exports contain private text. Graph exports can disclose paths, links, tags and metadata. Treat all exports as sensitive. Only select sources you intend to index.

ZIP processing compares local headers and central records, checks stored or streamed output lengths, CRC, limits and path components. YAML alias expansion remains disabled. The reader creates inert text and allowlisted DOM elements. Internal navigation only resolves selected collection IDs. PDF extraction executes no actions, font programs or scripts. The local similarity provider makes no network requests. Imported workspaces contain neither executable providers nor directory grants.

目录授权可能允许同源脚本持续读取。敏感资料请使用独立可信来源，断开不再使用的目录并在浏览器设置中撤销权限。断开目录仍保留本地副本。图谱导出也可能包含路径、引用及元数据，请保护所有导出文件。
