# Performance · 0.4.0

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
