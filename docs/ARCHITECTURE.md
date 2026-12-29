# Ripple · Spatial Intelligence for Markdown

## Core boundaries in 0.4.1

The [Core entry point](../src/index.ts) exposes the [SDK and v1 contracts](INTEROP.md). Imports below that entry point are implementation details. The boundary test walks static TypeScript imports and re-exports, checks runtime cycles and rejects host dependencies in core code. The SDK is built and consumed separately without Obsidian types. See the [release history](../CHANGELOG.md).

| Responsibility    | Owner                                                        | Invalidation and lifetime                                                                                                                                                                               |
| ----------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Document engine   | `documents/import`, `adapters`, `markdown`                   | Read selected bytes, validate paths and budgets, keep original text and parse changed inputs.                                                                                                           |
| Incremental index | `documents/catalog`, `dependencies`                          | A weakly keyed index owns 128 copy-on-write partitions, lookup keys and incoming edges. No chain of old catalogs is retained by the index.                                                              |
| Graph engine      | `core/graph-*`, `documents/relations`                        | Share ordered adjacency between label propagation and PageRank. Recheck weights and individual evidence before reusing an edge set.                                                                     |
| Search            | `core/filter-engine`, `query-parser`, `scoring`, `threshold` | A query change recomputes scores. A threshold change filters the cached scores. Structural predicates use the current graph.                                                                            |
| Semantic provider | `core/semantic`                                              | Model-keyed, in-memory, opt-in vectors. A single publication step follows validation and cancellation checks.                                                                                           |
| Persistence       | `workspace/portable`, `standalone/storage`                   | Portable data stays separate from IndexedDB, capabilities and transient caches. Only a committed revision replaces the active workspace.                                                                |
| Rendering         | `workspace/workspace-controller`, `renderers`                | Share eligibility and selection. Reuse seeded positions, projected points and hulls until their inputs change. Build spatial cells on demand. Release mode-owned workers and GPU resources on disposal. |
| Hosts             | `standalone`, `ui`, `services` and the plugin entry point    | Inject the file picker, shell, layout worker or Obsidian event adapter. UI and SDK bindings stay outside the core.                                                                                      |

## Browser workers and data flow

Web and Chrome use the same workbench in `src/standalone`. The Web host registers a static offline cache. Chrome packages a toolbar worker and side panel with no content scripts. The Obsidian entry point, VaultIndex and ItemView adapt official metadata and lifecycle events. Shared TypeScript compiles without SDK declarations. The browser build rejects host modules and unreviewed runtime dependencies. The retired preview UI, controls, metadata reader and styles had no live entry point. Detection adapters, state manager and the preview coordinate function still have contract tests and stay outside the bundles.

The file picker or drop handler supplies user-selected blobs. A dedicated worker enforces [input limits](MARKDOWN.md), parses changed documents, resolves links against the collection and computes graph analysis. An identical import short-circuits. Parsed documents include an exact text check and a non-security fingerprint. Path, title, alias and stem buckets track name lookups, including failed and ambiguous ones. An incoming index tracks resolved endpoints. A staged change removes old keys before inserting new ones. Only changed rows and their dependents resolve again on a warm catalog. Content budgets are applied in source order. On a warm path the full identity and order scan remains linear. Unchanged strings reuse validated byte counts. Text changes check type, NUL and file budget, then the aggregate budgets. Changed paths, membership and cold clones require full validation. Stable topology keeps the edge array. Nodes and document maps still take linear shallow copies on ordinary edits. When body search is enabled the ordered content budget is recomputed. A heading change also invalidates self-anchor diagnostics. Edited tag or property evidence invalidates inference independently of explicit edges.

The browser retains one indexing worker for the active collection from 1,000 sources onward. For a small edit with unchanged topology it can return changed rows and reuse analysis and layout. Cold workers rebuild reverse tables from cached documents. Full aligned explicit graphs can transfer typed ordinal, reference, weight, syntax, community and rank columns. The receiver reconstructs ordered objects and diagnostics from the source list. Inferred or unaligned results keep the structured-clone path. Both realms retain active source data. A small patch can skip unchanged 512-source IndexedDB batches without splitting the transaction. Smaller collections release the worker after each job. A failed commit discards the staged worker. Changing membership, paths, edge data, order or inferred relationships invalidates global analysis. PageRank retains twelve passes over the same neighbors in sorted order using contiguous numeric arrays. A new query or structural change recomputes graph proximity. Immutable nodes retain the last lexical matches. Selection and breadth-first paths use incident lists for current visibility.

[Adapters and interchange](INTEROP.md) separate literal document references from optional explanations. Inference is opt-in for the Web and extension hosts. The standalone vector API is separate from UI scoring. The worker stages its result before a single IndexedDB transaction. Cancelling terminates the worker. [Portable state](WORKSPACE.md) stores raw sources independently of derived graphs and caches.

Each opaque document ID identifies one graph node. Its path and title are independent. The catalog keeps ordered references, headings and diagnostics. Relation IDs identify ordered endpoints. Future section nodes can refer to the parent ID and heading separately. Browser snapshot revisions are local to one controller lifetime. The controller commits only after successful staging. The Obsidian adapter retains the incremental GraphIndex. Layout jobs transfer coordinates and indexed endpoints as typed arrays. Large 2D overviews rasterize all in-view points at pixel resolution. More detailed views use vector shapes.

All hosts share scoring, adjacency, layouts and renderer registry. The shortest path uses only visible links and respects syntax and minimum weight. Canvas picking searches nearby projected cells. The unselected, single-color Dense overview keeps projected coordinates in a Float64Array and batches the same squares as the full paint path. Any active selection, route, hover, custom colors or detailed zoom restores the general layer. A renderer can keep up to 30,000 endpoint pairs. They refer to the current projected points and expire with the visible edge array or layout. Labels avoid occupied boxes. Large Canvas batches request a CPU-friendly backing store following [software rendering measurements](PERFORMANCE.md). The Obsidian view can mount with a small graph while indexing continues. At the first transition to 1,000 nodes it recreates the active 2D canvas with the large-graph backing preference. The controller retains positions, camera and selection. Subsequent small fluctuations keep the current backing until a mode change. Web and Chrome supply a same-origin layout worker. The Obsidian bundle retains a self-contained worker. Mode changes cancel pending frames and release workers, controls, GPU objects, textures and listeners.

## Obsidian architecture inherited from 0.2

Ripple owns its graph state. No other graph plugin is required. The 0.1
read-only/detection adapters remain regression-tested source modules but are
not imported into the 0.2 production entry point or exposed as mode engines.

```mermaid
flowchart LR
  V[Official Vault and MetadataCache events] --> I[One incremental VaultIndex]
  I --> S[Immutable revisioned GraphSnapshot]
  S --> C[WorkspaceController]
  C --> F[One query / scoring cache / visible graph]
  C --> A[Adjacency / communities / PageRank]
  F --> R[Renderer registry]
  A --> R
  R --> P[Frontier Canvas + force worker]
  R --> D[Dense batched Canvas + LOD]
  R --> K[Cluster Canvas + cached hulls]
  R --> G[Galaxy Three.js + OrbitControls]
```

## Data and revisions

`core/types.ts` retains the original scoring data. Nodes now carry an explicit
vault path; resolved directed edges carry kind and positive occurrence weight.
The scoring adjacency is intentionally undirected and deduplicated. File
opening uses the actual path; no guessed filename or renderer index is used.

`GraphIndex` owns normalized immutable nodes and outgoing edges. Unchanged
upserts do not advance revision; deletes remove incident edges. A snapshot is
cached at its revision, with a timestamp, sorted nodes and valid endpoints.
`VaultIndex` is the only production metadata reader. Metadata-change events
invalidate specific paths. Creation/deletion/rename reconcile file identities;
resolved-link events refresh lightweight link metadata. Body strings are
optional and bounded, with mtime/size cache keys. Slider and mode events never
read the Vault. Large initial indexing yields periodically to the host.

One plugin-owned `WorkspaceController` subscribes to snapshots. It creates a
fresh scoring cache only on snapshot change, computes analysis once, preserves
surviving selections/positions, and publishes one VisibleGraph. Strict
thresholds use the same inclusive comparison in all modes. No renderer parses
queries or independently filters nodes. There is no implicit bridge exception.
See [SCORING.md](SCORING.md).

## Views, layouts and lifetime

The native ItemView opens in a regular workspace tab. The historic view type
and command ID are preserved for upgrades. Filter and selection are shared;
each mode owns independent positions, pins, camera/target and zoom. Switching
disposes the active renderer and retains its state. Filtering does not restart
Frontier physics or reseed layout. Active physics can continue moving unpinned
nodes, independently of the slider.

Frontier uses an embedded Blob Worker with deterministic seeded d3-force,
Barnes–Hut repulsion, link attraction and collision for graphs up to 10,000
nodes. Above that collision is omitted to bound cost. It supports node drag,
pin/unpin, pan, zoom and fit. A worker creation/error leaves navigation and the
existing layout available, with an explicit notice. A mode switch terminates
the worker and revokes its object URL.

Dense uses a deterministic grid, groups point colors, culls offscreen nodes,
hides edges below 0.3× and caps drawn links at 30,000. It draws at most 120
labels. This is a pragmatic Canvas mode, not Pixi.js or a claim of equivalent
upstream rendering throughput.

Cluster uses full-folder-seeded, deterministic label propagation (up to eight
passes), independent of filtering. Its grouping is a heuristic, not Louvain.
It caches visible community hulls in world coordinates, reprojects them on
camera changes, colors communities, marks cross-community links and supports
community selection. Up to 200 hulls and 10,000 highlighted bridge links are
drawn. The base edge budget is 30,000; all semantic node/edge counts remain
untruncated. No crossing-minimization guarantee is made.

Galaxy uses true xyz positions, a perspective camera, buffered Three.js Points
and LineSegments, ray picking and OrbitControls. The deterministic 3D layout is
a sphere with hashed radial depth; it is not a 3D force solver. Drag orbits,
right-drag pans, the wheel zooms. All eligible nodes enter geometry. Lines are
limited to 100,000, or 5,000 above 10,000 visible nodes, to reduce overdraw.
Missing WebGL 2 and context loss have explicit errors and a working mode
selector for recovery. Large software-WebGL context creation can be slow;
see the measured performance record.

Workspace state persists mode, each camera and pinned Frontier positions
through the official Workspace serialization API. Unpinned force positions are
recomputed after restart. Query strings, selection and body contents are
memory-only. Closing one view releases its renderer/subscriptions; disabling
the plugin also disposes the shared index/controller and all listeners. No
other plugin's settings, renderer, layout files or state is touched.

## Dependency and source boundaries

The independent browser and Core builds use markdown-it and YAML for document parsing. Bundle checks include parser notices and license text. The Obsidian compatibility bundle has two direct runtime dependencies, Three.js (MIT) and d3-force (ISC).
Three.js and OrbitControls are bundled in main.js. d3-force and its dispatch,
quadtree/timer dependencies are bundled into the embedded worker string. There
are no separate runtime chunks, CDN imports, downloaded fonts or assets.
Required upstream copyright and full license text are retained in main.js.
Build metadata inventories both main and worker inputs.

No code from the four reference plugin repositories was copied. The rationale,
exact source commits, dependencies and rejected extraction boundaries are in
[UPSTREAM_ENGINE_AUDIT.md](UPSTREAM_ENGINE_AUDIT.md). The design adopts useful
boundaries without adopting a second plugin lifecycle, index or persistence
system. [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md) distinguishes source,
bundled library code and development tooling.
