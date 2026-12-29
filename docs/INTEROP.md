# Ripple Core and interchange · v1

Run `npm ci` and `node --import tsx scripts/core-example.ts` from a checkout with Node 22. The [example](../scripts/core-example.ts) builds a catalog, stages a move, checks the index, queries a local provider and emits JSON. These are TypeScript source APIs. No separate npm distribution, AnamaAura integration or Glyphibe integration is required.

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

## 中文

按上表校验 JSON 的版本和字段，再验证端点与路径。关系的 inferred 字段区分推断和真实引用。推断关系不能还原为原文引用。原文 JSON 与 CSV 可导入新工作区，保留视图和排除文档请使用工作区备份。第三方适配器和提供器以源码接入。内置向量提供器只做本地词项哈希匹配，不能替代训练模型。
