# Ripple validation

## 0.4.1 · Consolidation

Run the following checks from an isolated checkout with Node 22, Python 3.12 and the browsers in `tests/browser/requirements.txt`. Use synthetic files in temporary profiles. The [performance matrix](PERFORMANCE.md) runs separately. Keep distinct output folders for every duration test. The [CI workflow](../.github/workflows/ci.yml) runs the short checks on each PR and the merged commit.

```sh
npm ci
npm run check
python tests/test_native_automerge.py -v
python -m pip install -r tests/browser/requirements.txt
python -m playwright install chromium firefox webkit
npm run test:browser
npm run test:standalone
python tests/browser/continuity.py
python tests/browser/consolidation.py
uv run --with jsonschema==4.25.1 python scripts/validate-schemas.py
node --import tsx scripts/compare-core.mjs ../0.4.0
python tests/browser/continuity.py --only-soak --duration 7320 --cycles 500 --output soak-041
python scripts/assess.py reports/browser/soak-041 reports/lifetime-041.json --soak-archive dist/ripple-web-0.4.1.zip
```

With a named continuity run, pass its output directory to `scripts/validate-schemas.py --input`. The default reads `reports/browser/continuity`.

The independent comparison needs the built 0.4.0 checkout described in [Performance](PERFORMANCE.md). It compares full rebuilds there with incremental catalogs here using 10,000 synthetic documents, content and metadata edits, a move, a deletion and weighted and inferred graphs. It checks exact reference diagnostics, relation provenance, scores, visible IDs and edges, analysis, community and individual selection, paths and the four initial layouts. The earlier 300-step randomized rebuild test remains in place.

The packaged fault tests cover a version 2 database and repeated reloads, cancellation, terminated indexing with an injected error, failure during a batched write, recovery after quota rejection, damaged view state and a failed WebGL context release. A forced release error must be surfaced and a 2D renderer must remain available. This does not guarantee a driver can reclaim the context without closing the tab. The directory tests use temporary origin-private storage, synthetic files, a substituted picker and injected permission results. Native permission prompts are NOT_TESTED.

The duration test records every cycle and runs for at least 7,200 seconds measured independently by the monotonic clock and UTC timestamps. The release example budgets two extra minutes. It updates a source in a 1,000-note workspace, verifies an exact title filter, clears it, visits all modes and switches between two workspaces. Samples cover active scripts, canvases, attached nodes, stale canvas handlers, global registrations and tracked WebGL contexts. CDP counters include unreachable nodes and handlers awaiting collection. Keep time series, first and last 50-cycle medians, maxima and slopes. A bounded sample is evidence for that workload only. The archive digest must match the file actually served.

Canvas waits check the exact mode, count, nonzero visible rectangle and one mounted canvas inside the page. Returning only a boolean avoids retaining a detached element through automation inspector handles. On Windows, `./scripts/observe-soak.ps1 -BrowserId PID -OutputFile PATH` optionally samples the test browser and direct children every 30 seconds. The script verifies the Playwright process ancestry first. Summed resident sets may double-count shared pages. Compare the private byte trend separately. Keep interrupted runs and diagnostic samples separate from complete duration tests.

The first two duration attempts stopped after 242 and 123 cycles. Profiling the synthetic page found detached canvases reachable through DevTools handles. With the original locator-based wait the detached root count rose from 83 to 408 between cycles 2 and 10. Repeating the same operations with a boolean visibility check yielded zero at both checkpoints. The remaining one text node per fill-and-clear cycle coincided with native undo commands. A separate Chromium page with one input and no application code reproduced that growth, reaching 508 nodes on cycles 500, 600 and 750. Those controls include explicit collections. The full mixed test uses normal garbage collection.

A subsequent 500-cycle run measured 7,200.00 seconds on the monotonic clock and 7,197.42 seconds between the UTC timestamps. The independent gate rejected it. Both readings and all samples remain in the evidence. The duration driver now schedules against both clocks and checks both at completion.

The accepted [duration series](https://github.com/styayur/ripple/releases/download/0.4.1/consolidation-evidence.zip) ran on the Web archive built at `ca1dcd0`. The original driver measured 7,320.00 monotonic seconds and 7,320.33 seconds between UTC timestamps over 500 cycles and 2,000 mode changes. The updated dual-clock scheduler was checked separately. Every end-of-cycle sample contained two workers, one canvas, 957 attached DOM nodes, zero stale canvas listeners and zero tracked live WebGL contexts. Page JS heap medians for the first and last 50 cycles were 7.93 and 8.30 MiB. Across 241 Windows samples, summed private memory for the browser and direct children rose from 485.69 to 646.07 MiB at the first and last 20-sample medians. Peak private memory was 657.25 MiB. Growth remains a monitoring concern.

正式长测的两个时钟均达到 7,320 秒，完成 500 轮和 2,000 次模式切换。每轮结束均有两个 Worker、一个画布和 957 个挂载节点。进程私有内存合计由前 20 次中位数 485.69 MiB 增至后 20 次的 646.07 MiB。该增长需要继续跟踪。原始数据、未通过的时钟校验及两次中断记录均在证据包内。

Before publication compare both platform builds, the strict ruleset and the exact PR and main CI runs. Supply the successful main run ID to [Pages](../.github/workflows/pages.yml). Compare every anonymous response body to the matching Web archive member. Repeat ZIP and production checks after publication, verify the Latest tag and recompute release checksums.

中文验收说明见[发行记录](../CHANGELOG.md)。对照使用临时合成资料。目录授权界面未做原生交互测试。真实设备、硬件 GPU、真实 Obsidian 客户端和 Chrome 商店审核均为 OUT_OF_SCOPE。持续运行记录保留每轮数据，浏览器计数包含尚未回收的对象，不能据此证明所有工作负载均无泄漏。

## 0.4.0 · Continuity

Use synthetic documents only. The portable input in tests/legacy-workspace.json was generated by fresh() at tag 0.3.0 with two Chinese notes, a query, selection, camera and pin. The 300-step seeded test compares every incremental snapshot, reference, diagnostic, analysis and query to an independent full rebuild. Additional checks cover aborts, invalid operations, path swaps, parser limits, provider rollback, inferred provenance and JSON/CSV round trips.

Run npm ci, npm run check, python tests/test_native_automerge.py -v and the benchmark commands in [Performance](PERFORMANCE.md). Install tests/browser/requirements.txt and Playwright Chromium, Firefox and WebKit. Run npm run test:browser, npm run test:standalone and python tests/browser/continuity.py. To repeat the local soak pass --cycles 120. Use [schema validation](INTEROP.md) after the ZIP tests. Verify two clean builds and both CI asset sets before deployment.

The continuity suite uses public app controls on a loopback server or the supplied --site. It exercises a real directory input, a Chromium origin-private directory in a fresh persistent profile with a substituted picker, an injected permission denial, quota failure, corrupt state, saved filters, a 1,000-document warm update and repeated workspace switches. Lifetime counts observe workers, attached canvases, detached canvas listeners, window/document registrations and WebGL context loss. They do not measure total GPU allocations. The browser matrix uses simulated touch and viewport sizes. See the release evidence archive and acceptance.json for measured results and post-merge checks.

Physical devices, hardware GPU, live Obsidian and Chrome Web Store review are OUT_OF_SCOPE. No actual user vault is part of the fixture. Older measurements below apply to their recorded versions.

本版仅使用合成资料。真实设备、硬件 GPU、真实 Obsidian 客户端和商店审核不在门禁内。移动视口、触控、权限撤销和配额不足均为模拟。真实执行范围及失败记录见发行证据。

## 0.3.0 · Emancipation

Baseline main was d14f0fc411d436efae2aedb6476ecdb55e6b1a9d, with no open issues or pull requests. Latest was 0.2.0. The two older releases and their four assets each are preserved. The refreshed main dependency tree already produced different plugin bytes from the original release. The fresh baseline passed 64 tests and 12 browser checks. It is a separate comparison point from the original 0.2 measurements below.

Local Windows x64, Node 22.24.0, Python 3.12 and Playwright 1.63.0. Synthetic inputs only. Test counts below refer to distinct checks, independent of repetition across runners.

| Suite               | Observed scope                                                                                                                               |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| TypeScript          | 83 passed, including 19 new document, security, migration, CSV and route tests                                                               |
| Native merge policy | 8 Python replay tests passed                                                                                                                 |
| SDK mock            | 12 Chromium checks passed with actual graphics and layout workers                                                                            |
| Web ZIP             | 14 black-box checks passed, including offline reload, cancellation, worker errors, storage abort, malformed imports and WebGL loss           |
| Chrome ZIP          | 12 checks passed in persistent Chromium, including unpacked installation, both worker lifetimes, side panel page, cold restart and workbench |
| Firefox             | 1 additional sample, Canvas and reload smoke check passed                                                                                    |

[Local archive observations](evidence/browser-v0.3.json) were made before the merge. The commit embedded in final assets and their checksums change on merge. CI artifacts and the release verification cover the merged bytes separately. The packaged browser tests use no application test hooks. They run through an independent static server, a fresh profile and unpacked ZIP. CDP stops the MV3 service worker and the side panel message wakes it. Testing the registered panel document and options does not certify the browser chrome menu itself.

**NOT TESTED** for 0.3.0: real Obsidian on all platforms, Edge, mobile, hardware GPU, assistive technology and an OS restart. No store approval claimed. Firefox coverage is limited to the smoke flow. The [benchmarks](PERFORMANCE.md) distinguish application wall time from graphics submission and callback intervals.

Run `npm ci`, `npm run check`, `python tests/test_native_automerge.py -v`, `python -m pip install -r tests/browser/requirements.txt`, `python -m playwright install chromium`, `npm run test:browser` and `npm run test:standalone`. The optional `--extra` flag to standalone.py needs Playwright Firefox. Commands to repeat the measurements are in the performance report.

Use the repository ruleset and the four required CI jobs on the PR and merged main. Compare both CI platforms and two clean builds, then dispatch Pages with the successful main CI run ID. Verify the anonymous site against the extracted Web ZIP and test a fresh extension profile before promotion. Redownload and verify every asset. The following historical release procedures and host results apply only to the older version.

# Ripple 0.2 validation

Pure tests, browser fixtures and real-host tests are recorded separately.
[GitHub Actions](https://github.com/styayur/ripple/actions) is authoritative for
per-commit CI outcomes and downloadable artifacts.

## Baseline protection

Before implementation, HEAD and origin/main were
c4ff05431df0e8bd2889cabf6b10188d606a5714, the worktree was clean, and tag
0.1.0-alpha.1 resolved to that commit. The four historical assets were present
with original digests. The original 53 tests, 10 browser checks, formatting,
lint, typecheck, build, license and vulnerability gates passed again. Work uses
feat/unified-graph-workspace-v0.2. No historical tags/assets are replaced.

## Current gates

**64 unit/contract tests** pass without skips. They cover existing query,
Unicode, score, monotonicity and error behavior plus immutable cached snapshots,
incremental edits/deletes, directed weights, endpoint consistency, revision/cache
invalidation, shared visibility across all modes, independent cameras/positions,
selection, strict bridge behavior, communities/PageRank/hulls/3D seeds, pinned
force nodes and lifecycle disposal. Legacy adapter tests are separate from
the 0.2 production mode implementation.

**12 browser checks** run actual view/index/controller/renderer code with a
mocked Obsidian SDK and real Canvas, Blob Workers and WebGL. They verify shared
65% eligibility, selection, real depth/orbit, independent cameras, keyboard
zoom, Mock host file opening, query rollback, empty graphs, body cache and
modified-body invalidation, dark/narrow layout, cleanup and explicit WebGL
failure recovery. [Evidence](evidence/browser-v0.2.json).

npm ci, Prettier, ESLint without warnings, strict TypeScript, production esbuild,
asset verification and dependency audits pass locally. The license gate checks
153 locked packages: 127 installed here, 26 other-platform optional binaries.
The known-vulnerability audit reports 0 vulnerabilities at audit time. The only
external host module is obsidian; Three.js and d3-force are bundled with full
MIT/ISC notices. Both main and worker source inputs are inventoried.

CI runs Node 22 quality jobs on Windows/Linux, Linux repeatability and actual
browser/render benchmarks. Hosted CI does not run real Obsidian. A workflow
definition alone is not a passing CI result; use the actual commit/run links.

## Real Obsidian integration

**PASSED within this scope:** Windows 11 Home build 26200, Obsidian API/app
1.14.5, desktop installer 1.13.7, Electron 43.3.0. The installed app/update binary
was launched with a newly created profile and synthetic 32-note vault under
reports/obsidian/. The actual opened vault path was verified before runtime
actions. No deployment, test data or writes touched the user's existing vault.

The 13 checks cover isolated startup, production three-file plugin loading,
opening/indexing, four real renderers with identical 65% IDs, shared query/
threshold/selection, genuine WebGL orbit, independent cameras, actual node
click/file opening, Frontier pins/fit/reset, query errors, real host appearance
changes, file create/modify/delete indexing, leaf-state restoration and plugin
disable/re-enable. Camera comparisons allow 1e-6 floating-point tolerance.

The final harness requires zero captured runtime errors and unchanged byte
hashes for all 32 initial notes. One additional test-owned note is created,
modified and deleted for indexing checks. The author-trust dialog is accepted
only in this newly authored isolated vault. Debug/host APIs in the harness are
not production plugin APIs. [Recorded checks and built-asset hashes](evidence/obsidian-v0.2.json).

Failed development runs are not counted as compatibility passes. The harness
initially enabled a plugin twice concurrently; the redundant enable was removed.
Windows CRLF fixtures were normalized by the host editor on open, so fixtures
now start with LF while retaining strict byte checks. Deleting the additional
fixture through the host API avoids racing its pending reads. No failing test
was skipped or relabeled a pass.

**NOT TESTED:** other host versions, macOS/Linux Obsidian, mobile, other GPUs,
large real vaults, real GPU/device-reset recovery, multi-window/popout workflows
and full OS reboot. Injected browser WebGL failure is not hardware certification.
Leaf restoration and plugin restart were exercised; those are distinct from
a complete operating-system/application cold-restart matrix.

## Performance and cost

The alpha main.js is 24,116 bytes; the 0.2 bundle is about 604 KiB because it
includes real Three.js and worker physics. Exact final bytes are in Release
metadata. Direct runtime dependencies increased 0→2, direct development
dependencies 9→11, locked packages 140→153, installed packages 114→127. Ripple
does not claim to be lighter than four installed plugins. The baseline build
reported 92 ms in the fresh audit; individual 0.2 esbuild observations were
roughly 128–166 ms. These are not timing distributions.

Baseline plugin startup/index/render times are **NOT MEASURED**. Real 32-note
0.2 plugin-ready wall observations were about 0.26–0.41 s, including host
trust/load and automation, not isolated onload timing.

Core synthetic graph: Node 26.7.0, Windows x64, links i→i+1/i+7/i+23, query
`ocean` keyword fixture, then 101 cached thresholds. One run, no
forced GC. [Raw core data](evidence/core-v0.2.json).

|  Nodes |   Edges | Normalize ms | First score ms | 101 thresholds ms | Analysis ms | 3D seed ms | Force setup + 2 ticks ms |
| -----: | ------: | -----------: | -------------: | ----------------: | ----------: | ---------: | -----------------------: |
|  1,000 |   2,969 |          5.8 |            8.9 |               2.1 |        21.0 |        1.5 |                     49.3 |
| 10,000 |  29,969 |         68.9 |           49.1 |              20.0 |       162.1 |        7.4 |                    214.7 |
| 50,000 | 149,969 |        307.8 |          241.3 |             163.0 |     1,039.7 |       19.9 |                    865.1 |

Observed heap deltas: 9.4/45.8/174.9 MiB. They include new analysis/layout work,
exclude peak memory, and are not directly comparable to the old core-only sample.

Renderer fixture: Chromium 153 headless SwiftShader, 1440×1000, mocked SDK with
real graphics. All modes completed at 1k/10k/50k candidates and 2k/20k/100k
directed links. Index plus controller wall times: approximately 43/751/2,742 ms.

| Mode     | 1k init ms | 10k init ms | 50k init ms | 50k sampled CPU draw ms | Observed JS heap MiB at 50k |
| -------- | ---------: | ----------: | ----------: | ----------------------: | --------------------------: |
| Frontier |         64 |          43 |          78 |                    16.4 |                         146 |
| Dense    |         30 |          66 |          90 |                    19.2 |                         149 |
| Cluster  |         40 |         313 |         310 |                    16.8 |                         142 |
| Galaxy   |        196 |       4,155 |      29,008 |                     0.2 |                          82 |

Galaxy's 50k software-WebGL context creation took 28,825 ms, geometry creation
37 ms and first render submission 33 ms. This slow result remains in the
record. CPU submission is not GPU completion; heap excludes workers/GPU. Raw
zoom intervals include outliers around 1.6 s in Frontier and 147 ms in Dense.
Do not infer guaranteed FPS. Later zooms cull many 2D points; they are not a
measurement with all nodes on screen. [Raw render data](evidence/render-v0.2.json).

These are synthetic, single-run observations, not real-Vault performance. The
benchmark timeout is 90 seconds so slow contexts are recorded, not discarded;
initialization/interaction errors still fail. Current-run reports are uploaded
separately by CI, rather than replacing these local observations.

## Reproduction and release

Run npm ci, npm run check, npm run test:browser, npm run bench and npm run
bench:render. Windows installed-host testing: npm run test:obsidian. For separate
source checkouts set UPSTREAM_AUDIT_ROOT and run npm run audit:engines. The
audit records hashes and copies no plugin code.

Release only after PR and final main CI pass. Build the merged source twice,
compare hashes with CI artifacts, create an unused matching tag, upload only
main.js/manifest.json/styles.css/SHA256SUMS.txt, then download and compare all
four files. The final report supplies actual PR, commit, CI and Release links.
