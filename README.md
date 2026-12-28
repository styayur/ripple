<img src="assets/ripple.svg" alt="Ripple" width="56" height="56">

# Ripple

Explore linked notes in Obsidian. Filter by title, tag or path, then switch between four views without losing your selection. [Install Ripple](#install-and-use) · [简体中文](README.zh-CN.md)

[![CI](https://github.com/styayur/ripple/actions/workflows/ci.yml/badge.svg)](https://github.com/styayur/ripple/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/styayur/ripple)](https://github.com/styayur/ripple/releases)
[![MPL-2.0](https://img.shields.io/badge/license-MPL--2.0-blue)](LICENSE)

![Ripple workspace running in real Obsidian 1.14.5](docs/screenshots/workspace-dark.png)

## Install and use

Requires desktop Obsidian **1.14.5+**. Only Windows 11 / 1.14.5 has real host
verification; other desktop versions/platforms and mobile are **NOT TESTED**.

1. Download `main.js`, `manifest.json` and `styles.css` from
   [Release 0.2.0](https://github.com/styayur/ripple/releases/tag/0.2.0).
2. Put the three files into `<vault>/<configDir>/plugins/ripple-graph-filter/`.
   Use your actual configuration directory; the default is `.obsidian`.
3. Reload and enable **Ripple Graph Workspace** in Community plugins.
4. Run **Ripple Graph Workspace: Open graph workspace** or click the waves icon.

Use the toolbar to choose modes and control the camera. Click a node to select
it and open its note beside the graph; Ctrl-click selects without opening.
Frontier nodes can be dragged to pin them. **Node details** provides pin,
community and neighbor actions, plus a keyboard-accessible node list. Galaxy
uses left-drag to orbit, right-drag to pan and the wheel to zoom.

Installation is manual. Ripple has no community directory listing.

## View modes

| Mode     | Implemented behavior                                                                      | Limits                                                                     |
| -------- | ----------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Frontier | 2D force layout in a worker; node drag, pin/unpin, camera controls                        | Active physics moves unpinned nodes; large layouts can take time to settle |
| Dense    | Batched Canvas points, static grid, viewport culling and label/edge LOD                   | Edges hidden below 0.3×; at most 30,000 drawn links and 120 labels         |
| Cluster  | Folder-seeded label propagation, colored hulls, cross-community links and group selection | Heuristic grouping, not Louvain; at most 200 drawn hulls                   |
| Galaxy   | Actual 3D points/lines, perspective camera, orbit/pan/zoom and ray picking                | Requires WebGL 2; deterministic xyz layout, not a 3D force solver          |

## Relevance filtering

Enter words, quoted phrases or field terms: `title:Graph`, `alias:Reference`,
`tag:systems`, `path:Research`, `content:cache`, `Graph -path:Archive`.
Body matching requires **Index options → Include note text**. Queries are
keyword ranking, not AI or semantic understanding.

Raise the threshold to hide lower-scoring notes. **Clear filters** restores the graph. Expand **Node details** to inspect each contribution. See [scoring](docs/SCORING.md).

## Privacy and state

Ripple initiates no network requests and has no accounts, telemetry, advertising,
remote model services or remote code loading. Runtime libraries and the force
worker are bundled into `main.js`; there are no CDN assets or extra chunks.
The Obsidian application's own update/network behavior is separate from Ripple.

Metadata comes from the official Vault/MetadataCache APIs. Only resolved
Markdown links become graph edges. Body indexing is off by default; enabling
it reads locally up to 32,768 characters per note and 8 million characters in
total. Indexes, body text, queries and selection stay in memory. Mode, cameras
and pinned Frontier coordinates use Obsidian workspace serialization. No
Markdown, frontmatter, tags, links, file paths, Canvas files or other plugins'
settings are written by Ripple.

## Limits

The current index limit is 50,000 Markdown notes. Unresolved targets,
attachments and Canvas cards are not candidates. Node lookup lists the first
200 visible notes; narrow the query to locate others. All counts and scoring
use the full candidate graph. Renderer LOD affects drawn links/labels, never
the shared eligible-node set. Galaxy draws at most 100,000 links, reduced to
5,000 above 10,000 visible nodes. Very large software-WebGL context creation
can be slow; synthetic timings include those stalls and are not FPS promises.

Unpinned force positions restart after reload; cameras and pins are restored.
There is no automatic bridge retention, 3D physics, crossing minimization,
AI concept extraction or automatic link writing. Community quality depends on
the graph/folder structure. Large real vaults, other GPUs, macOS/Linux host
integration and mobile are **NOT TESTED**.

## Development and tests

```sh
npm ci
npm run check
npm run bench
python -m pip install -r tests/browser/requirements.txt
python -m playwright install chromium
npm run test:browser
npm run bench:render
```

`npm run test:obsidian` runs the installed Windows desktop app with a **new**
profile and synthetic vault under `reports/obsidian/`. It never deploys to an
existing vault. It uses host debug APIs in the test harness only. It requires
an installed Obsidian and Playwright; it is a local integration test, not a
claim that hosted CI runs Obsidian. [Recorded scope](docs/VALIDATION.md).

See [architecture](docs/ARCHITECTURE.md), [upstream engine assessment](docs/UPSTREAM_ENGINE_AUDIT.md)
and [legacy adapter boundaries](docs/ADAPTER_COMPATIBILITY.md). No source from
the four reference plugins was copied. The directly used libraries are
Three.js (MIT) and d3-force (ISC), with their own notices retained in the bundle.

Report issues at [GitHub Issues](https://github.com/styayur/ripple/issues) with
versions, mode, query, hardware and reproducible synthetic notes. Do not upload
private vault contents. See [CONTRIBUTING.md](CONTRIBUTING.md).

Ripple source is [MPL-2.0](LICENSE). Bundled libraries retain their original
licenses and copyrights; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

For vulnerabilities, [report privately](SECURITY.md) and use a synthetic vault for examples.
