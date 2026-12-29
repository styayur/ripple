# Performance · 0.4.1

## Matched runs on Windows

The [full comparison](https://github.com/styayur/ripple/releases/download/0.4.1/PERFORMANCE.zh-CN.md) and [raw data](https://github.com/styayur/ripple/releases/download/0.4.1/consolidation-evidence.zip) include 1,000, 10,000 and 50,000 documents. These are the 50,000-document results. Cells show median / P95 in ms unless indicated. The earlier 0.2.0 fixture only supports the Core and mock rendering comparisons.

| Workload                           | Samples per version |               0.3.0 |               0.4.0 |               0.4.1 |
| ---------------------------------- | ------------------: | ------------------: | ------------------: | ------------------: |
| First single-file edit             |                 100 |   837.51 / 1,253.88 |     262.12 / 422.42 |       36.62 / 52.65 |
| Warm edits                         |                 100 |     866.18 / 996.30 |     258.86 / 378.08 |       26.19 / 32.89 |
| V8 heap increase in MiB            |                 100 |     467.35 / 494.75 |     651.37 / 660.55 |     474.25 / 485.40 |
| File change to populated draw      |                  10 | 5,494.35 / 7,083.50 | 4,609.70 / 6,627.90 | 2,958.30 / 4,228.10 |
| File chooser to draw               |                  10 | 5,747.58 / 7,364.75 | 4,856.10 / 6,870.03 | 3,213.09 / 4,329.13 |
| Main-thread blocking during import |                  10 | 1,604.00 / 1,977.00 | 1,104.50 / 1,987.00 |   497.00 / 1,252.00 |

First-edit P95 fell 87.5% and median heap delta fell 27.2% against 0.4.0. With a stored ZIP, the median populated draw came 46.2% earlier than in 0.3.0. In 0.4.1 the separate in-page medians for complete index receipt, persistence and search readiness were 2,374.40, 2,784.95 and 2,862.95 ms. Cold OS caches and hardware acceleration were not controlled. The machine also ran synthetic stability checks. These results apply to the stated workload.

First query P95 rose from 425.46 to 455.07 ms against 0.4.0. The median pick-to-inspector time fell from 114.12 to 99.38 ms. The median layout worker heap reading rose from 34.33 to 41.04 MiB. Main and indexing worker readings fell from 212.16 to 130.58 MiB and 145.56 to 90.13 MiB respectively. The three 2D Web pan medians fell. Cluster still took 666.24 ms for four pointer moves. Galaxy Web switch time rose from 191.48 to 215.80 ms, with maxima of 362.00 and 459.29 ms. The longest IndexedDB transaction took 287.80 ms versus 179.50 ms even though the median decreased. Ten samples give a maximum for P95.

同机复测中，5 万篇文档首次编辑 P95 较 0.4.0 降低 87.5%，多份目录共存的堆增量中位数降低 27.2%。存储型 ZIP 有效首帧中位数较 0.3.0 降低 46.2%。索引接收、原文持久化、可检索状态与有效绘制独立计时。首次查询 P95、Web Galaxy 切换中位数、最长存储事务和布局 Worker 堆读数仍有上升。三个二维模式的平移中位数、页面堆与索引 Worker 堆读数下降。十轮软件渲染无法推断硬件帧率或罕见长尾。详见[性能报告](https://github.com/styayur/ripple/releases/download/0.4.1/PERFORMANCE.zh-CN.md)。

### Four-mode mock host at 50,000 nodes

| Initialization, ms |                 0.2.0 |             0.3.0 |           0.4.0 |           0.4.1 |
| ------------------ | --------------------: | ----------------: | --------------: | --------------: |
| Frontier           |        65.68 / 154.22 |   100.21 / 140.89 |  84.01 / 161.25 |  90.35 / 231.11 |
| Dense              |       100.00 / 123.28 |   166.39 / 198.41 | 142.19 / 161.76 | 111.51 / 169.49 |
| Cluster            |       369.63 / 783.95 | 784.96 / 1,094.60 | 284.88 / 607.86 | 196.54 / 263.94 |
| Galaxy             | 34,822.33 / 37,567.16 |   356.93 / 521.53 | 136.09 / 226.93 |  90.77 / 186.45 |

The ten-run toolbar checks missed the 0.2.0 median targets for Frontier and Dense by 24.67 and 11.51 ms. Their paired median-difference intervals were −11.7 to +48.8 ms and −61.8 to +56.5 ms. The first check reselects the active Frontier after the host loads its synthetic index. A fit and redraw can be pending just before the Dense switch. Cluster and Galaxy improved against all three versions. Web and mock Galaxy initialization have different results.

模拟宿主十轮中，Frontier 和 Dense 的工具栏计时中位数分别慢于 0.2.0 约 24.67 和 11.51 ms。Frontier 测量开始时视图已挂载。切换 Dense 前，上一模式的适配重绘可能尚未完成。Cluster 和 Galaxy 在模拟宿主中快于三个旧版。Web 和模拟宿主的 Galaxy 结果需分开解读。

### Additional 50k measurements

In 100 fresh mock browsers per version, loading the synthetic graph to a populated Frontier draw took 1,889.55 / 2,585.90 ms in 0.2.0, 1,482.10 / 2,208.40 ms in 0.4.0 and 1,473.90 / 2,208.40 ms in 0.4.1. In all 300 cases the populated draw preceded the first toolbar change event. The separate toolbar interval for Frontier remained slower at 65.06 ms median versus 52.84 ms in 0.2.0. Dense switch wall time was 96.13 / 160.02 ms versus 103.01 / 198.71 ms in 0.2.0. From the change event to a populated draw, Dense and returning to Frontier took 25.10 and 64.20 ms at the median, compared to 45.80 and 105.00 ms in 0.2.0. The longer series preserves the original misses above.

For Web, ten independent profiles per version each cycled ten times through Dense, Cluster and Galaxy with four pointer moves and 16 wheel events per mode. The 100 samples per mode share ten page lifetimes. Against 0.4.0, Galaxy switch time rose from 111.85 / 141.92 to 115.34 / 150.66 ms. Median scene geometry setup rose from 10.50 to 16.70 ms. Median pan time decreased from 97.38 to 95.31 ms while P95 rose from 102.83 to 134.18 ms. Repeated Dense pan medians rose from 124.03 to 159.87 ms. Cluster pan medians decreased from 495.89 to 439.80 ms. The repeated interactions differ from the single pass immediately after import.

The isolated Node archive repeat used ten rounds per version. From 0.4.0 to 0.4.1 median import alone changed from 201.97 to 196.12 ms for stored entries and 5,939.03 to 5,862.26 ms for Deflate. Concurrent tests saw much longer pauses, up to 80.26 seconds in 0.4.1. The importer through `importFiles` is byte-identical to 0.4.0. The faster Web result includes downstream indexing, transfer, storage and rendering.

每版 100 次新开模拟浏览器，0.4.1 从开始装载到 Frontier 有效绘制的中位数为 1,473.90 ms，0.2.0 为 1,889.55 ms。三版每次均先出现有效绘制，再收到工具栏事件。单测工具栏仍较慢。Dense 切换中位数为 96.13 ms，0.2.0 为 103.01 ms。Web 在 10 个独立配置各切换 10 轮时，Galaxy 切换中位数和拖动 P95、Dense 拖动中位数仍高于 0.4.0。解压单独复测的差值较小，并发负载下有长暂停。原始观测全部保留。

## Which measurements can be compared

The original [0.2 Core](evidence/core-v0.2.json) observation used Node 26.7.0. [0.2 rendering](evidence/render-v0.2.json) was a single Chromium software run on the mock host. That version had no standalone Web importer or document catalog. [0.3 documents](evidence/documents-v0.3.json), [Web](evidence/web-v0.3.json) and [rendering](evidence/render-v0.3.json) are individual observations. The [0.4.0 evidence ZIP](https://github.com/styayur/ripple/releases/download/0.4.0/continuity-evidence.zip) contains five rounds per available comparison. Its 50,000-document heap delta of 650.26 MiB and edit P95 of 1,754.39 ms came from the in-memory harness. P95 was the maximum of five. Retain those historical samples below and compute release deltas only from matching reruns.

Use independent worktrees for the numeric tags `0.2.0`, `0.3.0`, `0.4.0` and the candidate. Use each lockfile and the same Node 22.24.0, Python 3.12.16 and Playwright 1.63.0 installation. In each checkout run `npm ci`, `npm run build` and `node scripts/browser-harness.mjs`. Install Chromium with the matching Playwright. The commands below assume sibling directories named after each version. Change the output parent for every rerun. Run the drivers from the candidate.

```sh
python scripts/consolidation.py ../0.2.0 reports/matrix/core --compare ../0.3.0 ../0.4.0 . --tasks core --rounds 10
python scripts/consolidation.py ../0.3.0 reports/matrix/updates --compare ../0.4.0 . --tasks updates --edits 100 --structural 10
python scripts/consolidation.py ../0.3.0 reports/matrix/legacy --compare ../0.4.0 . --tasks documents --rounds 100
python scripts/consolidation.py . reports/matrix/mock --compare ../0.2.0 ../0.3.0 ../0.4.0 --tasks render --rounds 10
python scripts/consolidation.py . reports/matrix/web --compare ../0.3.0 ../0.4.0 --tasks standalone --rounds 10
node --import tsx scripts/archive-benchmark.mjs reports/matrix/archive.jsonl 3 ../0.3.0 ../0.4.0 .
node --import tsx scripts/archive-benchmark.mjs reports/matrix/archive-repeat.jsonl 10 ../0.3.0 ../0.4.0 .
python scripts/assess.py reports/matrix reports/assessment.json
```

Measurements at 1,000, 10,000 and 50,000 remain separate. Each output includes raw JSON or JSONL, environment, execution logs and a completion marker. The drivers verify historical Core and document script hashes, distinct mode coverage and edge counts. The assessment script independently recomputes the main statistics. P95 and P99 use nearest rank, so small samples cannot estimate rare tail behavior. The paired bootstrap resamples whole rounds 5,000 times with seed 41. The intervals are descriptive and cover neither other machines nor long-term variation.

- The historical document test starts a fresh process per round, includes all scales in order and keeps multiple catalogs alive. At 50,000 documents it checks 190,000 edges. The single edit includes the merge and catalog update. Heap delta is V8 heap usage after the workload less its initial reading, with no forced collection. It excludes external memory, browser processes, UI and GPU allocations.
- The warm series retains an index for 100 edits, then verifies nodes, edges, documents and resolutions against a new full build. It separately records cold construction, parse alone, JSON encoding, analysis, layout seeds, cached and invalidated queries, unchanged input, moves, link changes and deletions. Full comparisons follow each structural series. Node GC notifications and memory fields are observational. Rename, link and delete each have ten samples. Each version runs its warm operations in one process per scale.
- The Web fixture uses a stored ZIP, a new Chromium context at 1440×900 and unmodified app bytes. The legacy clock includes Playwright file selection. The in-page clock starts at file input change. Worker result receipt includes transfer and deserialization. Index completion in the worker precedes this upper bound. Persistence is the completion event of the source transaction. Search readiness requires a received result, a closed progress dialog and an enabled query. An exact title lookup then verifies the returned document. A first graph requires positive drawn nodes in Frontier. The harness also waits for the expected visible count, then verifies a grid pick and reloads a saved filter. These timings measure application events and CPU submission. They cannot establish display scan-out or GPU completion.
- Web long tasks come from PerformanceObserver. Blocking time sums duration above 50 ms per recorded long task. JS heap readings are per realm. The Windows browser working set excludes other processes. Missing Worker or OS readings are unavailable, never zero. The separate archive test compares stored and Deflate entries with byte-identical inputs between versions and validates every recovered string. Its decode-only and parse-only clocks are independent passes. They cannot be subtracted from the app timings.
- Mock rendering uses 1440×1000 and 100,000 edges at 50,000 nodes. Initialization includes mode selection and browser round trips. Frontier is already mounted after loading the graph. Web Frontier startup is included in the ZIP clock. Zoom callback intervals, Web pan wall time and CPU draw submission answer different questions. All browser performance measurements use Chromium SwiftShader. Hardware FPS and VRAM are OUT_OF_SCOPE.

If a run stops between completed jobs, repeat the identical command with `--resume`. The driver checks environment and input hashes, preserves measured outputs and executes missing jobs only. A partial file or incomplete series requires investigation. Keep its original directory. When no long tasks are reported, their event count is zero and event quantiles are unavailable. Every import still has a blocking-time observation.

The release evidence includes `drivers/delivery` with additional probes. Copy those scripts to `reports/delivery-0.4.1` in the checkout. Place the historical worktrees under `reports/consolidation/<version>` and copy the candidate Web ZIP to `reports/consolidation/grid-soak.zip`. From the built candidate checkout, run `python reports/delivery-0.4.1/switch-probe.py repeat 10 10`. For the extra Web probe first run the matrix above with output under `reports/consolidation/final` and save its assessment as `reports/consolidation/final/assessment.json`. Then use `python reports/delivery-0.4.1/galaxy-web.py repeat-web.jsonl 10 10`. These supplementary probes keep the original size and record the additional timing boundaries independently.

See [validation](VALIDATION.md) for fault injection, exact semantic comparisons and the two-hour workload. [Architecture](ARCHITECTURE.md) describes the remaining linear passes and the [release history](../CHANGELOG.md) identifies shipped builds.

## Historical performance · 0.4.0

Measure numeric tags 0.2.0 and 0.3.0 in separate worktrees with their own lockfiles. Build each checkout with Node 22.24.0. The 0.2.0 renderer harness starts at 1,000 nodes. Later releases also include 32. All use 1,000, 10,000 and 50,000, with every mode measured. Browser automation includes command round trips and scheduling. Inspect the 0.3.0 originals below separately from the new repeated measurements.

Use npm run bench:render, npm run bench:documents and npm run bench:standalone. The latter two apply from 0.3.0. Save reports/render-benchmark.json, documents.json and standalone-benchmark.json after each run as KIND-VERSION-RUN.json, where KIND is render, documents or standalone. Run python scripts/performance.py FOLDER --candidate 0.4.0-rc after five complete rounds. It checks scale and counts, retains every observation and reports the median and nearest-rank P95. For five values P95 is the maximum. Timing samples at each size remain separate. Animation callback intervals are pooled by mode and size. The evidence archive also includes intermediate implementations and slow samples.

## Continuity results at 50,000 documents

Windows 11 build 26300 x64, AMD family 25 model 117, Node 22.24.0, Python 3.12, Playwright 1.63 with Chromium 153.0.8010.12 and SwiftShader. Each cell gives median / P95 in milliseconds unless indicated, five runs per version. The in-memory corpus has 190,000 edges. The 1440×1000 mock-host fixture has 100,000 directed edges. The Web harness imports a ZIP into a fresh 1440×900 context. A dash means the older harness did not measure the scenario.

| Operation             |                 0.2.0 |               0.3.0 |                0.4.0 |
| --------------------- | --------------------: | ------------------: | -------------------: |
| Edit one document     |                     — | 1,501.24 / 1,653.17 |    371.27 / 1,754.39 |
| Parse and resolve     |                     — | 1,927.92 / 3,663.06 |  2,271.72 / 6,613.29 |
| First query           |                     — |     458.69 / 524.59 |      439.08 / 903.27 |
| Cached query          |                     — |       12.23 / 12.74 |         8.98 / 14.11 |
| Heap delta (MiB)      |                     — |     463.70 / 491.80 |      650.26 / 662.25 |
| Fixture Frontier init |        92.43 / 144.82 |      99.43 / 178.26 |      107.80 / 153.24 |
| Fixture Dense init    |       104.84 / 190.92 |     188.19 / 209.18 |      131.02 / 214.50 |
| Fixture Cluster init  |       462.84 / 765.08 |   912.47 / 1,020.30 |      313.73 / 363.19 |
| Fixture Galaxy init   | 34,516.83 / 34,731.51 |     191.29 / 489.23 |      231.10 / 288.02 |
| ZIP to first draw     |                     — | 5,176.21 / 7,655.49 | 6,329.94 / 12,519.96 |
| Pick to inspector     |                     — |     108.53 / 162.00 |      106.75 / 172.37 |
| Web Frontier pan      |                     — | 1,494.23 / 1,636.19 |      737.25 / 833.33 |
| Web Dense pan         |                     — |     322.62 / 410.96 |      254.38 / 482.56 |
| Web Cluster pan       |                     — | 1,735.68 / 1,982.27 |    892.71 / 1,143.01 |
| Web Galaxy pan        |                     — |       97.78 / 99.14 |       93.28 / 376.09 |
| Web Dense switch      |                     — |     263.59 / 608.16 |      149.70 / 246.02 |
| Web Cluster switch    |                     — |     857.22 / 929.31 |      341.11 / 477.82 |
| Web Galaxy switch     |                     — |     257.97 / 456.01 |      207.14 / 416.36 |

The edit median fell 75.3%, meeting the 50% target. Its slowest run was 6.1% slower. A warm edit reuses resolved rows and search data, while validation, snapshot serialization and ordered traversal still scale with the collection. Forward and reverse dependencies and retained snapshots cost memory. The heap sample includes multiple catalogs and excludes browser workers and GPU memory. Import now builds those dependencies and computes fingerprints. ZIP time to first draw rose 22.3% at the median. The samples do not isolate individual causes or garbage collection.

Cluster beat both baselines. Frontier and Dense initialization still missed the 0.2.0 target by 16.6% and 25.0% respectively. They still allocate and project the complete point set. Dense improved against 0.3.0, but an intermediate synchronous pixel readback caused multi-second stalls. The release uses a reusable transparent point layer. All four Web pan medians improved. Tail latency remains high, especially for Dense and Galaxy, and a large 2D pan can still take over a second.

Galaxy results are mixed. Fixture initialization regressed 20.8% at the median even as geometry, context creation and first submission medians fell. The Web switch improved 19.7%. Browser task scheduling and automation are included in wall times. First and cached query medians improved, with worse P95. Five runs cannot establish that Galaxy or query latency is regression-free. These remain open performance risks.

[Download measurements, logs and screenshots](https://github.com/styayur/ripple/releases/download/0.4.0/continuity-evidence.zip). Use summary.json for all sizes, sample counts and input filenames. The 0.4.0-rc measurement label identifies the source and scripts of PR commit 1b80319, measured before the squash merge. Intermediate 0.4.0 and 0.4.0-final files document the earlier experiments. All three are source builds. The GitHub Actions run and the release checksums identify the distributed archives separately.

五轮同机测试中，5 万篇单文件更新中位数降低 75.3%，P95 上升 6.1%。Cluster 初始化已快于两个旧版，Frontier 和 Dense 仍慢于 0.2.0。四个模式的 Web 平移中位数均有改善。ZIP 首帧、内存占用、部分查询和交互尾延迟仍有回退。Galaxy 在模拟宿主中初始化变慢，在 Web 包中切换变快。样本量为 5，P95 即最大值。以上均为合成数据和软件渲染结果。

## 0.3.0 historical record

Windows x64, Node 22.24.0, Chromium 153.0.8010.12 headless with SwiftShader. Each row is one synthetic observation. CPU submission, event-to-result wall time and requestAnimationFrame intervals measure different things. Neither hardware GPU execution nor displayed FPS was measured. Heap figures exclude workers and GPU memory. No forced GC.

## Application

A fresh local Web ZIP, 1440×900 and a stored ZIP of mixed-size documents. The test includes UTF-8 filenames, no-outgoing documents, densely linked neighborhoods and cross-folder WikiLinks. Import runs from setting the file input to observing a Frontier draw. Pan includes four pointer moves and an animation callback. Picking uses a projected Dense grid coordinate and waits for the inspector.

|  Notes | ZIP to draw ms | Dense switch ms | Cluster switch ms | Galaxy switch ms | Pick ms | Frontier pan ms |
| -----: | -------------: | --------------: | ----------------: | ---------------: | ------: | --------------: |
|     32 |            276 |              56 |                83 |              116 |      16 |             114 |
|  1,000 |            248 |              84 |                64 |              393 |      30 |             109 |
| 10,000 |          1,396 |             185 |               182 |              149 |      17 |             259 |
| 50,000 |          5,312 |             165 |               531 |              180 |      89 |             797 |

At 50k, a Cluster pan took 1,056 ms. Dense pan outliers of 1,218 ms at 32 and 1,066 ms at 1k remain in the record. An [earlier run](evidence/web-v0.3-first.json) took 7,461 ms at 50k for the import. [Raw workbench data](evidence/web-v0.3.json). Results include host scheduling and automation.

A different [in-memory benchmark](evidence/documents-v0.3.json) feeds source strings directly to the parser, without browser transfer. The 50,000-document, 190,000-edge run took 2,040 ms to parse and resolve. A one-file edit took 1,003 ms, repeating resolution took 1,043 ms and rebuild plus edge verification took 2,113 ms. First and cached queries took 333 and 10.5 ms. The heap delta with several catalogs live was 493 MiB. Identical imports in the UI can stop before re-resolution. A changed target still requires full link resolution. Large collections can cause pauses during main-thread transfer, sorting and scene updates.

## Same fixture before and after

The fresh [d14f0fc baseline](evidence/render-d14f0fc.json) and [0.3 renderer run](evidence/render-v0.3.json) use the inherited Chromium mock-host fixture, 1440×1000 with 50,000 nodes and 100,000 directed edges. They are separate from the Web application measurements.

| Mode     | Baseline init ms | 0.3 init ms | Baseline sampled CPU ms | 0.3 sampled CPU ms |
| -------- | ---------------: | ----------: | ----------------------: | -----------------: |
| Frontier |               62 |          93 |                    22.7 |               20.9 |
| Dense    |               89 |         103 |                    41.6 |               36.9 |
| Cluster  |              387 |         684 |                    23.8 |               11.2 |
| Galaxy   |           26,599 |          85 |                     0.4 |                0.4 |

The [initial 0.3 run](evidence/render-v0.3-first.json) still spent 25,581 ms creating the last WebGL context. Requesting CPU-friendly large Canvas backing stores reduced that stall on this machine. In the final sample the context took 20 ms. All three 2D initializations took longer than the baseline. Browser scheduling, driver and cache variation preclude general speedup claims.

With the fixed 149,969-edge core fixture the first score changed from 281 to 288 ms and 101 cached thresholds from 145 to 170 ms. [Old core](evidence/core-d14f0fc.json) · [New core](evidence/core-v0.3.json). This baseline has no independent Web import metric.

Run `npm run bench`, `npm run bench:documents`, `npm run bench:render` and `npm run bench:standalone` after building and installing test browsers. Reports go to reports/. Repeated renderer switches, worker termination, WebGL loss and cold extension restart have functional tests. Long-duration soak, hardware reset and peak GPU memory are unmeasured.

## 中文摘要

以上为 Windows 软件渲染单次观测。5 万篇 Web ZIP 导入至首帧约 5.31 秒，Cluster 平移约 1.06 秒。旧版相同模拟宿主基准中 Galaxy 初始化开销显著下降，三个二维模式的初始化时间均上升。CPU 提交和动画回调间隔不能代表硬件帧率。
