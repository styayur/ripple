# Performance · 0.4.0

Measure numeric tags 0.2.0 and 0.3.0 in separate worktrees with their own lockfiles. Build each checkout with Node 22.24.0. The 0.2.0 renderer harness starts at 1,000 nodes. Later releases also include 32. All use 1,000, 10,000 and 50,000, with every mode measured. Browser automation includes command round trips and scheduling. Inspect the 0.3.0 originals below separately from the new repeated measurements.

Use npm run bench:render, npm run bench:documents and npm run bench:standalone. The latter two apply from 0.3.0. Save reports/render-benchmark.json, documents.json and standalone-benchmark.json after each run as KIND-VERSION-RUN.json, where KIND is render, documents or standalone. Run python scripts/performance.py FOLDER --candidate 0.4.0-rc after five complete rounds. It checks scale and counts, retains every observation and reports the median and nearest-rank P95. For five values P95 is the maximum. Timing samples at each size remain separate. Animation callback intervals are pooled by mode and size. The evidence archive also includes intermediate implementations and slow samples.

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
