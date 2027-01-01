# Markdown compatibility

Import UTF-8 .md, .markdown or .mdown documents, a folder tree or a ZIP. A multi-file selection provides basenames. Folder selection includes its root. ZIP paths start at the archive root. Paths are NFC-normalized, relative, slash-separated and case-sensitive for identity. Ripple rejects absolute paths, colons, backslashes, control characters, empty segments, `.` and `..`. The normalized path can have up to 64 components and 1,024 UTF-16 code units.

- The parser uses markdown-it's CommonMark preset with GFM tables and strikethrough. It handles reference links, inline links and WikiLinks such as `[[Note#Heading|caption]]`. It skips fenced and inline code. Task boxes remain text. Full GFM conformance is outside this release.
- Initial delimited YAML uses the core schema. Duplicate keys, malformed mappings, aliases and unknown tags are rejected. Primitive properties and primitive arrays feed the metadata field. Display titles use YAML title, first heading or path stem. Tags come from YAML and inline hashtags. The outline keeps heading level, text and a normalized anchor.
- Relative targets resolve from the source directory. Leading slash targets start at the collection root. A bare WikiLink tries a same-directory path, then a root path or unique normalized stem, title or alias. Explicit paths disambiguate. Encoded UTF-8 components are decoded. Missing or ambiguous targets produce diagnostics. A missing anchor on a known target keeps the document link and records an anchor warning.
- Each ordered pair has at most one edge. Repetition increases weight. Mixed links retain their contributing syntaxes. Self links can navigate headings. External URLs and images are inert. The reader constructs allowlisted elements and text. **Source** shows the imported Markdown.
- Body scoring is off initially. When enabled it indexes up to 32,768 characters per document and 8 million in total. For Markdown files the reader and backups retain the full text even when the scoring index is truncated.

## Additional document adapters in 0.4

TXT is literal UTF-8. HTML extraction reads text, simple headings and local anchors. It ignores scripts, frames and styling and never loads an HTML document. It is a bounded tokenizer, so malformed markup and complex entities can lose structure. PDF input is limited to 2 MiB. Ripple reads classic page content streams with direct lengths, stored or Flate compressed, simple Latin text and UTF-16BE strings with a BOM. Page content follows object order. Extraction accepts at most 1,024 streams, 10,000 objects and 8 MiB expanded content. Unsupported object streams, font maps, encryption, invalid encodings and missing text fail explicitly. Scans need an external text layer. Verify text ordering and character fidelity against the original. No PDF bytes are retained.

## Import budgets

Up to 50,000 sources, 2 MiB per document and 64 MiB combined UTF-8 data. The input batch and expanded ZIP data have separate 64 MiB caps. Single-disk classic ZIP supports stored and raw DEFLATE entries. Encryption, ZIP64, symlinks and recursive archive expansion are unsupported. A 200× expansion limit applies. The importer checks paths, flags, offsets, local names, streamed lengths and CRC. YAML is limited to 16,384 characters. Each document is capped at 80,000 parsed pieces, 10,000 references, 4,096 headings and 1,024 tags or metadata values. A catalog accepts up to 500,000 references.

An identical path and text is a duplicate. Different text at a known path updates the existing ID. Conflicting files at one path within a batch fail together. Distinct paths with equal text remain separate. Parse errors, cancellation and failed writes leave the previous collection available. Reimport a corrected batch.

## 中文摘要

支持 UTF-8 Markdown、含根目录的文件夹及普通 ZIP。相对链接从源目录解析，WikiLink 优先同目录，跨目录同名请写明路径。标题依次取 YAML 标题、首个标题和文件名。检查器显示未解析链接及缺失锚点。同一批次内同路径内容冲突时整批回滚。每篇 2 MiB、总计 64 MiB、最多 50,000 篇。不执行 HTML、脚本或远程图片。TXT 按纯文本读取。HTML 提取静态文本和本地链接。PDF 仅支持部分经典文本流，按对象顺序提取，不保留二进制文件。复杂字体映射、加密、无文本层和不支持的编码会报错。请核对字符及顺序。
