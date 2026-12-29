import { buildCatalog, checkCatalog, mergeFiles, transact } from '../src/documents/catalog';
import { hybrid } from '../src/documents/relations';
import { documents, graphJSON, queryResults, diagnostic } from '../src/documents/exchange';
import { LocalVectors } from '../src/core/semantic';
import { fresh } from '../src/workspace/portable';

const sources = mergeFiles(
  [],
  new Map([
    ['Sea.md', '# Sea\n#water [[Bay]]'],
    ['Bay.md', '# Bay\n#water [Sea](Sea.md)'],
  ]),
);
const initial = buildCatalog(sources);
const { catalog } = transact(sources, initial, [
  { type: 'move', id: sources[0]!.id, path: 'Coast/Sea.md' },
]);
checkCatalog(catalog);
const graph = hybrid(catalog, { ...fresh('Example').settings, inferred: true });
const vectors = new LocalVectors();
await vectors.update(new Map([...graph.docs].map(([id, doc]) => [id, doc.body])));
console.log(
  JSON.stringify(
    {
      documents: documents(catalog),
      graph: graphJSON(graph),
      results: queryResults(graph, 'tag:water'),
      vectorMatches: await vectors.search('water'),
      model: vectors.version,
      exampleError: diagnostic(new Error('Invalid document')),
    },
    null,
    2,
  ),
);
