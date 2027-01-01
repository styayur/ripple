# Scoring and visibility contract

All scores are deterministic values in [0, 1]. The slider divides its percent by
100 and retains a node iff `score >= threshold`, unless it matches an exclusion.
Scores do not depend on the slider, displayed node count, or previously visible
set. Visibility is intersected with the original candidate visibility. The
threshold comparison is inclusive. At 0%, zero-score nodes remain eligible.

## Query grammar

At most 512 UTF-16 code units and 32 whitespace-separated terms. Double quotes group
phrases (also after `field:`). A leading `-` excludes. Supported fields:
`text` (default), `title`, `alias`, `tag`, `path`, `content`, `link`, `metadata` and
`is`. See [required terms and predicates](#continuity-query-additions). No regular
expressions, backslash escape syntax, OR, parentheses or query evaluation.
Unknown fields, unclosed quotes, and empty values are errors; the previous
successful result remains visible. Text is NFKC-normalized, lowercased and
whitespace-collapsed. This is Unicode-aware substring/token matching, without
language stemming, synonym expansion or embedding models.

## Lexical score L

For each positive term, evaluate eligible fields and take the highest weighted
match. Whole-field equality = 1, whole-token equality = 0.9, substring = 0.6,
no match = 0. Token boundaries use Unicode letters/numbers, `_`, `#`, `/`, `-`.
Phrases match as whole fields or substrings. Tag values have a leading `#`
removed; query tags should be written `tag:water`.

| Field                                | Weight |
| ------------------------------------ | -----: |
| Title                                |   1.00 |
| Alias                                |   0.95 |
| Tag                                  |   0.90 |
| Raw internal reference target        |   0.85 |
| Collection-relative path             |   0.55 |
| Primitive frontmatter key/value text |   0.45 |
| Body text (opt-in and bounded)       |   0.35 |

`L` is the arithmetic mean of the best match per positive term. Fields restrict
where a term can match. Missing metadata contributes zero. This is ranked
matching for unprefixed terms. Required terms and predicates must match. Exclusion matches use the same matching
rule, and any positive match on an excluded term removes the node at every
threshold. Negatively excluded nodes can remain topology intermediates, but
never become visible or act as strong-match seeds.

## Structural terms

Treat resolved edges as undirected. Remove duplicate/reverse links, dangling
endpoints and self links before scoring. Strong lexical seeds have `L >= 0.6`
and do not match exclusions. A multi-source BFS computes distance to the
nearest seed, up to three hops. `P = 1 / (distance + 1)` when reachable within
three hops, otherwise zero. A seed has P = 1. Compute this once per query.

`D = log(1 + degree) / log(1 + maxDegree)`, with maxDegree at least 1. Isolated
nodes have D = 0. These topology terms provide modest context, not meaning.

## Final score

A matching exclusion or a missing required term hides the node even at 0%.
An empty query restores the original view. With only exclusions, each remaining
candidate scores 1.

For other queries, a candidate scores 1 if **each** positive term either
satisfies a requirement or matches the entire title or alias in an eligible
field. For example, `+tag:coast` can reach 100% even when the title is unrelated.
Otherwise the score is `S = min(0.999999, 0.85L + 0.10P + 0.05D)`.

Example: an isolated exact title match has score 1. An isolated whole-body
match has L = 0.35, P = 0, D = 0, so S = 0.2975. A node with no lexical match
can get a small structural score. Raising the threshold cannot re-add it.

There is no optional bridge retention in this version. A bridge below the
threshold is hidden even if it connects two retained nodes. This is covered by
tests; no bridge exception bypasses the strictness control.

The view shows each term's winning field/weight plus L/P/D. Slider input is
debounced for 100 ms; the engine caches the last query's scores. A graph refresh
creates a new engine so cached topology cannot leak between snapshots.

## Continuity query additions

A leading + makes a term mandatory. An equals sign at the start of a value makes the term mandatory and requires equality after normalization. For example, `tag:=coast` accepts the complete tag `coast`, while `+tag:coa` also accepts `coastal`. A required match contributes one, and an unmet requirement excludes the document even at threshold zero. Quotes keep a phrase together. Unprefixed terms retain soft averaging and exclusions retain priority. The link field scores raw internal reference targets at 0.85. Use metadata for property text. The required is:broken predicate includes anchor warnings and ambiguity. is:orphan checks undirected degree and is:duplicate checks a shared normalized title or filename stem. Relevance sorts descending, then by path. Stored searches keep the text and threshold. The standalone provider API has no effect on these scores.

用 + 指定必选条件，值前加 `=` 时，必须匹配完整字段。例如 `tag:=coast` 只匹配完整标签 `coast`，而 `+tag:coa` 也匹配 `coastal`。只有必选条件时，符合条件且未被排除的文档得满分。双引号保留短语，减号排除。link: 搜索内部链接目标，metadata: 搜索属性。is:broken 包含锚点异常和歧义，is:orphan 表示没有邻接点，is:duplicate 检查重名。常用查询保存文本和阈值。
