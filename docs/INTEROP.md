# Ripple Core and interchange · v1

Extract [ripple-core-0.4.1.zip](https://github.com/styayur/ripple/releases/download/0.4.1/ripple-core-0.4.1.zip) and run `node example.mjs` with Node 22+. Import named exports from `./index.js` in an ES module. The archive includes declarations for TypeScript, the [example](../scripts/core-example.ts), v1 schemas and notices. It has no npm install step, browser UI, Obsidian SDK or cross-repository runtime. From a checkout use `npm ci`, `npm run build` and `node --import tsx scripts/core-example.ts`. `npm run check:artifacts` also checks an isolated consumer under NodeNext.

Only the exports of [src/index.ts](../src/index.ts) form the Core entry point. Treat returned snapshots, sources, parsed records and maps as immutable. `mergeFiles` assigns document IDs. `buildCatalog` indexes ordered sources. `transact` stages puts, moves and deletions against the matching sources and catalog. Keep its returned pair together and discard the old pair when no longer needed. A deserialized catalog has no local lookup cache. Rebuild from validated sources before updating it. `checkCatalog` can verify internal consistency in tests. `hybrid` derives a view of inferred relations. Pass the original catalog into the next transaction. `queryResults` and `graphJSON` export ranked hits and topology. The SDK omits UI, renderer, worker transport, storage and browser permission internals.

## Exchange documents

| Record       | Schema                                          | Consumer guidance                                                                                                       |
| ------------ | ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Document     | [document](../schemas/v1/document.json)         | Import an array with stable id, relative path and text. Parsed metadata is regenerated. PDF text replaces binary input. |
| Node         | [node](../schemas/v1/node.json)                 | Join by document ID. Graph JSON omits bodies but can reveal titles, links, tags and paths.                              |
| Relation     | [relation](../schemas/v1/relation.json)         | Select by type. Preserve direction, provenance, inferred flag, confidence and explanation.                              |
| Query result | [query-result](../schemas/v1/query-result.json) | Results carry the original query, score from zero to one and field reasons.                                             |
| Error        | [error](../schemas/v1/error.json)               | Use diagnostic(error). Compare the code and treat messages as private local data.                                       |

Schemas use JSON Schema 2020-12 and are served below [schemas/v1](https://styayur.github.io/ripple/schemas/v1/document.json). Require the expected version, allow additive fields and validate endpoints after shape validation. An ID is scoped to a collection. Never evaluate text or assume a path grants filesystem access. Normalize and validate paths and budgets with readSources. To reproduce the schema checks run the packaged continuity suite then `uv run --with jsonschema==4.25.1 python scripts/validate-schemas.py`.

**Export graph** includes nodes, aggregated edges for existing consumers, and v1 relations. Each explicit occurrence records its syntax, zero-based ordinal and target spelling. Its weight is one occurrence. Aggregates use configured weights. WikiLinks have their own type. HTML and Markdown use explicit. Optional tag and metadata edges join successive members sharing a normalized value in source order. A pair carries one explanation per inferred type. Confidence 0.8 and 0.65 are policy labels, not probabilities. Similarity compares sets of up to 128 tokens from 2,048 indexed characters with at most eight recent overlapping candidates. It requires three shared tokens and Jaccard of at least 0.5. Edges are undirected and show the measured ratio. The weights from 1 to 100 multiply evidence for the display threshold. Mode filters operate on the shared visible edges. Analysis uses the full enabled graph.

Source JSON and source CSV can create new workspaces. CSV accepts path,text or id,path_json,text_json with quoted JSON string literals for lossless round trips. The separate node and link tables are analysis projections. Use [workspace backup](WORKSPACE.md) to retain excluded documents and view state.

## Implement an adapter or provider

- Implement [DocumentAdapter](../src/documents/adapters.ts). Register a unique lowercase extension and MIME type in an AdapterRegistry. An extension wins over MIME hints. Decode bytes with extract, then parse text into title, body, metadata, headings, references and inert preview pieces. The browser intentionally admits a fixed extension list. To ship another parser, update that allowlist and picker, review limits and licenses and cover hostile input and bundle size. No runtime plug-in loading occurs.
- Implement [SemanticProvider](../src/core/semantic.ts) with a model ID, version, fixed dimensions and a cancellable embed method returning finite Float32 values. Supply it to LocalVectors. Call update with changed text by ID and null for deletes. The index stores up to 65,536 chunks by default and compares fingerprints and exact text before reuse. Writes publish atomically. Clear the cache on disposal and create a new index after a model change. Implement VectorIndex for independent storage. Search returns best chunk cosine scores. Use fuse to combine normalized keyword and provider matches after applying exclusions.
- The included token hash provider is deterministic and offline. It can collide and cannot infer meaning from paraphrases. The UI uses keyword scores. No trained model, remote inference, persistent vector store or cross-repository runtime dependency ships.

### Vector compatibility and ranking

The opaque `LocalVectors.version` key is `JSON.stringify([1, model, version, dimensions])`. The first number identifies the vector format. Both strings must be non-blank and the dimension must be an integer from 1 through 8,192. Change the provider version when tokenization, embedding weights or preprocessing changes. Use a fresh index whenever the key changes. A cached hit, a delete and a completed asynchronous embedding all check compatibility. Cancelled, failed or superseded batches publish no partial changes.

The default chunks are 1,024 UTF-16 units with surrogate pairs kept together. A shifted chunk can reuse a vector only within a document after both fingerprint and text match. The index copies and normalizes finite Float32 vectors. A zero vector gives no positive hit. Exact search examines every chunk, keeps the highest positive cosine per document and retains the earliest equal offset. A bounded heap stores at most the requested number of document hits. Results sort by descending score, then ascending UTF-16 ID. Fusion accepts one score per ID per active input, each in [0, 1]. A missing match contributes zero. The default is 70% keyword and 30% vector. The second input supplies the offset when both contribute.

## 中文

解压 [Core SDK](https://github.com/styayur/ripple/releases/download/0.4.1/ripple-core-0.4.1.zip)，在 Node 22 以上运行 `node example.mjs`。仅从 `./index.js` 导入公开接口，随包附带声明、示例、许可和 v1 Schema。示例完成独立索引、移动文档、增量更新、查询与图谱导出。请将返回的原文列表与对应目录一起保存，按只读数据使用。下次事务仍传入原始目录，推断关系只用于派生视图。

模型标识、版本及 1 至 8,192 的维度共同决定兼容性。更换模型或预处理规则后需更新版本并新建索引。分块复用须同时匹配指纹与原文。失败或取消的整批更新不会生效。检索遍历全部分块，每篇只保留最高正余弦分，并列优先最早偏移。默认融合权重为关键词 70%、向量 30%，同分按文档标识的 UTF-16 顺序排列。

按上表校验 JSON 的版本和字段，再验证端点与路径。关系的 inferred 字段区分推断和真实引用。推断关系不能还原为原文引用。原文 JSON 与 CSV 可导入新工作区，保留视图和排除文档请使用工作区备份。可通过 SDK 接入第三方适配器和提供器。内置向量提供器只做本地词项哈希匹配，不能替代训练模型。
