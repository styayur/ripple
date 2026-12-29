# Changelog

## 0.4.1 — Consolidation

- Share unchanged index partitions, graph edges, analysis and layout across ordinary document updates.
- Transfer compact graph data and persist changed source batches in one transaction. Export a backup before the [database upgrade](docs/WORKSPACE.md).
- Reuse projections, pick from presented coordinates and renew the 2D canvas when the host finishes loading a large graph.
- Validate vector compatibility, keep the best matching chunks and ship a host-independent [Core archive](docs/INTEROP.md).
- [Release notes / 发行说明](docs/releases/0.4.1.md) · [Performance](docs/PERFORMANCE.md) · [Validation](docs/VALIDATION.md)

## 0.4.0 — Continuity

- Refresh read-only folders and preserve independent sources with v3 workspace backups and recovery.
- Invalidate affected links, retain unchanged analysis and transfer packed layout inputs. See [performance](docs/PERFORMANCE.md).
- Search references, require terms, save queries and inspect optional inferred relationships.
- Read TXT, HTML text and a bounded PDF subset. Exchange documents through JSON or CSV. See [versioned contracts](docs/INTEROP.md).
- [Release notes / 发行说明](docs/releases/0.4.0.md) · [Validation](docs/VALIDATION.md)

## 0.3.0 — Emancipation

- Launch the independent Web workbench and Chrome MV3 tab with local path search in the side panel.
- Import Markdown folders, multiple files and ZIP archives. Resolve relative links, WikiLinks, anchors and ambiguous targets. Read source safely.
- Keep named workspaces, portable backups, pins, cameras, selections and filters. Export graph JSON and CSV.
- Share four rendering modes, explainable scoring, neighbor highlighting and visible paths. Keep Obsidian identity and state compatibility. Real 0.3 host integration is NOT TESTED.
- [Release notes](docs/releases/0.3.0.md) · [Checks and limits](docs/VALIDATION.md)

## 0.2.0 — 2026-10-26

- Replace the limited sidebar preview with a native full workspace tab and
  shared graph/filter/selection controller.
- Add Frontier worker force layout with dragging/pins, Dense grid/LOD,
  Cluster communities/hulls/bridge markers and genuine WebGL Galaxy navigation.
- Preserve each mode's camera/layout through switches; serialize cameras and
  pinned coordinates through Workspace state.
- Add immutable revisions, directed resolved links, incremental dirty-path
  indexing and bounded opt-in body cache.
- Add real Windows Obsidian 1.14.5 integration evidence, renderer/browser tests,
  synthetic large-graph measurements, source/license inventory and updated docs.

Limitations and complete evidence are in docs/releases/0.2.0.md and
docs/VALIDATION.md. No community directory approval is claimed.

## 0.1.0-alpha.1 — 2026-10-26

- Add independent graph filtering with Unicode queries, fields and exclusions,
  bounded opt-in body indexing, lexical/proximity/degree explanations and
  inclusive 0–100% thresholds.
- Add a standalone sidebar graph, fixed preview coordinates, live counts,
  score details, empty/error states and clear/restore. State is memory-only.
- Audit four target repositories. Add a version-pinned read-only GraphFrontier
  snapshot adapter and detection-only adapters for the other three targets.
- Add strict type/lint/format gates, unit/Mock tests, browser fixture checks,
  synthetic benchmarks, license/provenance and known-vulnerability audits,
  repeatable production build and Linux/Windows CI.

Prerelease limitations: no external write/restore capability, no real Obsidian
integration verification, no mobile support, no community submission or approval.
The alpha suffix requires manual installation under current directory rules.
