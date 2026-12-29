# Workspace portability

Backups use UTF-8 JSON. The file contains private Markdown and paths. Protect it like the original collection.

| Field                            | Meaning                                                                                                         |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| format, version                  | `ripple`, integer 2                                                                                             |
| id, revision, name               | Workspace UUID, optimistic write revision and display name                                                      |
| sources                          | Array of `{id, path, text}`. IDs begin with `d-` and survive same-path edits and backup recovery.               |
| settings                         | Language, theme, color source, minimum weight, syntax filter, body indexing and exact-path or folder exclusions |
| query, threshold, selected, mode | Last valid search, inclusive 0–100 threshold, document IDs and active view                                      |
| cameras                          | Initialized modes mapped to position, target and zoom                                                           |
| positions                        | Frontier document/coordinate pairs including the pinned flag. Unpinned positions may continue moving.           |

The portable importer also accepts a minimal version 1 interchange envelope. It allocates fresh IDs and default view state. No earlier Ripple Web release is implied.

```json
{
  "format": "ripple",
  "version": 1,
  "name": "Example",
  "files": [{ "path": "A.md", "text": "# A" }]
}
```

A restore creates a new workspace and preserves v2 document identities. Invalid names, IDs, paths, camera coordinates, query syntax or unsupported versions fail before commit. Supplied indexes are rejected. Ripple regenerates the graph from source. Renaming an external file creates a new document on import. Delete the old entry manually. Exclusion hides documents while retaining their sources for later inclusion. Deletion removes the local source from the current workspace. Independent backups and other workspaces are unaffected.

The origin-local IndexedDB database is `ripple-markdown`. The stores are `list`, `state`, `sources` and `active`. Imports replace sources and metadata in one transaction. View changes save the smaller state record. A stale revision rejects concurrent writes. **Rebuild index** re-parses included documents. Worker results, derived nodes, diagnostics and score caches live in memory. The offline cache contains only packaged assets.

**Export graph** produces included nodes without bodies and directed edges as JSON, or separate node and link CSVs. CSV quotes cells, escapes quotes and prefixes potential spreadsheet formulas with an apostrophe. Use workspace backup for full recovery.

## 备份与恢复

点击工作区名称备份或恢复。备份包含完整原文和路径，恢复为新的工作区。排除路径仍保留原文，删除文档或工作区才会移除相应本地副本。清理站点数据将丢失工作区，请另存备份。迁移浏览器或扩展时使用 JSON 备份。图谱导出文件仅供分析。
