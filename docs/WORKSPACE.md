# Workspace portability

Backups use UTF-8 JSON. The file contains private Markdown and paths. Protect it like the original collection.

| Field                            | Meaning                                                                                                         |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| format, version                  | `ripple`, integer 3                                                                                             |
| id, revision, name               | Workspace UUID, optimistic write revision and display name                                                      |
| sources                          | Array of `{id, path, text}`. IDs begin with `d-` and survive same-path edits and backup recovery.               |
| settings                         | Language, theme, color source, minimum weight, syntax filter, body indexing and exact-path or folder exclusions |
| query, threshold, selected, mode | Last valid search, inclusive 0–100 threshold, document IDs and active view                                      |
| cameras                          | Initialized modes mapped to position, target and zoom                                                           |
| positions                        | Frontier document/coordinate pairs including the pinned flag. Unpinned positions may continue moving.           |

Version 3 adds up to 50 saved queries with thresholds, up to 32 folder bindings and optional relation weights. A binding contains the relative root, member IDs, last known permission and focus preference. Handles are never exported. Restoring a backup clears automatic checks and requires a fresh selection. Version 2 from 0.3.0 retains its identifiers, ordered text, selection, pins, cameras and filter settings. The new fields default to empty or disabled. Workspace IDs are regenerated on import to avoid replacing other copies.

The portable importer also accepts a minimal version 1 interchange envelope. It allocates fresh IDs and default view state. No earlier Ripple Web release is implied.

```json
{
  "format": "ripple",
  "version": 1,
  "name": "Example",
  "files": [{ "path": "A.md", "text": "# A" }]
}
```

A restore creates a new workspace and preserves v2 document identities. Invalid names, IDs, paths, camera coordinates, query syntax or unsupported versions fail before commit. Supplied indexes are rejected. Ripple regenerates the graph from source. Reimport is path-based. Within a bound directory a unique unchanged text moving between two paths retains the old ID. Ambiguous moves and moves with edits are treated as removal and addition. Exclusion hides documents while retaining their sources for later inclusion. Deletion removes the local source from the current workspace. Independent backups and other workspaces are unaffected.

The origin-local IndexedDB database is `ripple-markdown`. Database version 2 adds a separate handles store to `list`, `state`, `sources` and `active`. Imports replace sources and metadata in one transaction. View changes save the smaller state record. A stale revision rejects concurrent writes. **Rebuild index** re-parses included documents. On invalid view state recover validated sources into a new workspace. The old records survive this operation. Quota, conflict or interrupted transactions keep the last committed generation. Uncommitted edits can be lost. If the sources themselves are damaged, restore an independent backup. Close older tabs before upgrading. PDF sources contain extracted text only. Worker results, derived nodes, diagnostics and score caches live in memory. The offline cache contains only packaged assets.

**Export graph** produces included nodes without bodies and directed edges as JSON, or separate node and link CSVs. CSV quotes cells, escapes quotes and prefixes potential spreadsheet formulas with an apostrophe. Use workspace backup for full recovery.

## 备份与恢复

点击工作区名称备份或恢复。备份包含完整原文和路径，恢复为新的工作区。排除路径仍保留原文，删除文档或工作区才会移除相应本地副本。清理站点数据将丢失工作区，请另存备份。迁移浏览器或扩展时使用 JSON 备份。图谱 JSON 和节点、边 CSV 仅供分析。原文 JSON 或 CSV 可恢复所含文档。版本 3 兼容 0.3.0 的版本 2 备份，保留文档标识和视图。目录句柄不随备份转移，需重新选择并主动打开焦点检查。若视图损坏，可将有效原文恢复到新工作区。原文损坏请使用独立备份。PDF 仅保留提取文本。
