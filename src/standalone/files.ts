import { limits, markdown } from '../documents/import';
import type { Input } from '../documents/import';
export function selected(files: FileList) {
  return Array.from(files, (file) => ({ file, path: file.webkitRelativePath || file.name })).filter(
    (entry) =>
      markdown.test(entry.path) || (!entry.path.includes('/') && /\.zip$/i.test(entry.path)),
  );
}
export async function dropped(data: DataTransfer, signal: AbortSignal) {
  const inputs: Input[] = [];
  let count = 0;
  async function visit(entry: FileSystemEntry) {
    signal.throwIfAborted();
    const path = entry.fullPath.slice(1);
    if (++count > limits.files + 10000 || path.split('/').length > 64) throw Error('Folder limit');
    if (entry.isFile) {
      if (markdown.test(path) || (!path.includes('/') && /\.zip$/i.test(path))) {
        const file = await new Promise<File>((ok, fail) =>
          (entry as FileSystemFileEntry).file(ok, fail),
        );
        inputs.push({ path, file });
      }
    } else {
      const reader = (entry as FileSystemDirectoryEntry).createReader();
      for (;;) {
        const entries = await new Promise<FileSystemEntry[]>((ok, fail) =>
          reader.readEntries(ok, fail),
        );
        if (!entries.length) break;
        for (const child of entries) await visit(child);
      }
    }
  }
  const entries = Array.from(data.items, (item) => item.webkitGetAsEntry?.());
  if (!entries.length || entries.some((entry) => !entry)) return selected(data.files);
  for (const entry of entries) await visit(entry!);
  return inputs;
}
const groups = [
  [
    'Coast',
    'Tidal pools',
    'Salt marsh',
    'Reef ecology',
    'Shorebirds',
    'Kelp forests',
    'Estuaries',
    'Sand dunes',
    'Sea stacks',
  ],
  [
    'Ocean',
    'Ocean currents',
    'Deep water',
    'Tides',
    'Marine snow',
    'Bioluminescence',
    'Whale song',
    'Upwelling',
    'Plankton',
  ],
  [
    'Sky',
    'Weather systems',
    'Trade winds',
    'Water cycle',
    'Monsoons',
    'Cloud atlas',
    'Sea fog',
    'Cyclones',
    'El Niño',
  ],
  [
    'Fieldwork',
    'Field journal',
    'Underwater sound',
    'Coastal survey',
    'Night dives',
    'Mapping reefs',
    'Research vessels',
    'Observation deck',
    'Photo archive',
  ],
];
export function sample(): Input[] {
  return groups.flatMap(([group, ...names], g) =>
    names.map((name, i) => {
      const links = new Set([names[(i + 1) % 8], i ? names[0] : names[4], names[(i + 3) % 8]]);
      if (i === 0 || i === 2 || i === 5) links.add(groups[(g + 1) % 4]![1 + i]);
      const body = [
        'Twice a day the ocean retreats, leaving small worlds in the rocks. Record the changes in salinity and temperature as the tide returns.',
        'Wind, density and the rotation of the Earth move seawater across ocean basins. Follow a drifting buoy to trace the exchange of heat.',
        'Air rising over a warm sea cools into clouds. Watch the horizon for a shift in wind direction before the next shower.',
        'Keep a log of the light, depth and local time. Compare these notes with the observations from the last expedition.',
      ][g];
      return {
        path: group + '/' + name + '.md',
        file: new Blob([
          '---\ntags: [' +
            group!.toLowerCase() +
            ', marine]\nseason: ' +
            (i % 2 ? 'winter' : 'summer') +
            '\n---\n# ' +
            name +
            '\n\n' +
            body +
            '\n\n## Related observations\n\n' +
            [...links].map((n) => '- [[' + n + ']]').join('\n'),
        ]),
      };
    }),
  );
}
