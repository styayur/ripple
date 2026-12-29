import { VIEW_MODES, camera2D } from '../core/graph-model';
import type { CameraState, ViewMode, Position } from '../core/graph-model';
import { parseQuery } from '../core/query-parser';
import { isRecord } from '../core/types';
import { limits, safePath } from '../documents/import';
import type { Source } from '../documents/import';
import { validateSources } from '../documents/import';
import type { Coloring, WorkspaceController } from './workspace-controller';

export interface Settings {
  theme: 'light' | 'dark' | 'system';
  lang: 'en' | 'zh';
  color: Coloring;
  weight: number;
  relation: 'all' | 'markdown' | 'wiki' | 'tag' | 'metadata' | 'similarity' | 'explicit';
  weights: Record<'markdown' | 'wiki' | 'tag' | 'metadata' | 'similarity', number>;
  inferred: boolean;
  exclude: string[];
  body: boolean;
}
export interface Binding {
  root: string;
  focus: boolean;
  permission: 'granted' | 'prompt' | 'denied' | 'reselect';
  members: string[];
}
export interface Workspace {
  format: 'ripple';
  version: 3;
  saved: { query: string; threshold: number }[];
  bindings: Binding[];
  id: string;
  name: string;
  revision: number;
  settings: Settings;
  mode: ViewMode;
  threshold: number;
  query: string;
  selected: string[];
  cameras: Partial<Record<ViewMode, CameraState>>;
  positions: [string, Position][];
  sources: Source[];
}
export function fresh(name: string, lang: Settings['lang'] = 'en'): Workspace {
  return {
    format: 'ripple',
    version: 3,
    saved: [],
    bindings: [],
    id: crypto.randomUUID(),
    name,
    revision: 0,
    settings: {
      lang,
      theme: 'light',
      color: 'folder',
      weight: 1,
      relation: 'all',
      inferred: false,
      weights: { markdown: 1, wiki: 1, tag: 1, metadata: 1, similarity: 1 },
      body: false,
      exclude: [],
    },
    mode: 'frontier',
    query: '',
    threshold: 50,
    selected: [],
    cameras: {},
    positions: [],
    sources: [],
  };
}
function check(value: unknown): asserts value {
  if (!value) throw Error('Invalid Ripple workspace');
}
function coordinate(n: unknown) {
  return typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= 1e7;
}
export function restore(value: unknown): Workspace {
  check(
    isRecord(value) &&
      value.format === 'ripple' &&
      typeof value.name === 'string' &&
      value.name.trim() &&
      value.name.length <= 100,
  );
  if (value.version === 1) {
    check(Array.isArray(value.files) && value.files.length <= limits.files);
    const data = fresh(value.name);
    data.sources = value.files.map((file: unknown) => {
      check(isRecord(file) && typeof file.path === 'string' && typeof file.text === 'string');
      return { id: 'd-' + crypto.randomUUID(), path: file.path, text: file.text };
    });
    validateSources(data.sources);
    return data;
  }
  check(
    (value.version === 2 || value.version === 3) && !('index' in value) && !('snapshot' in value),
  );
  const defaults = fresh(value.name);
  check(isRecord(value.settings));
  const w = (value.version === 2
    ? {
        ...value,
        version: 3,
        saved: [],
        bindings: [],
        settings: { ...value.settings, weights: defaults.settings.weights, inferred: false },
      }
    : value) as unknown as Workspace;
  check(
    typeof w.id === 'string' &&
      /^[a-f0-9-]{36}$/.test(w.id) &&
      Number.isSafeInteger(w.revision) &&
      w.revision >= 0,
  );
  validateSources(w.sources);
  const ids = new Set(w.sources.map((s) => s.id));
  check(
    VIEW_MODES.includes(w.mode) &&
      typeof w.query === 'string' &&
      Number.isInteger(w.threshold) &&
      w.threshold >= 0 &&
      w.threshold <= 100,
  );
  parseQuery(w.query);
  const s = w.settings;
  check(
    isRecord(s) &&
      ['en', 'zh'].includes(s.lang) &&
      ['light', 'dark', 'system'].includes(s.theme) &&
      ['folder', 'type', 'community', 'property', 'tag'].includes(s.color) &&
      Number.isInteger(s.weight) &&
      s.weight >= 1 &&
      s.weight <= 10000 &&
      ['all', 'wiki', 'markdown', 'tag', 'metadata', 'similarity', 'explicit'].includes(
        s.relation,
      ) &&
      typeof s.inferred === 'boolean' &&
      isRecord(s.weights) &&
      Object.keys(defaults.settings.weights).every((key) => {
        const n = s.weights[key as keyof Settings['weights']];
        return Number.isInteger(n) && n >= 1 && n <= 100;
      }) &&
      typeof s.body === 'boolean',
  );
  check(
    Array.isArray(s.exclude) &&
      s.exclude.length <= 128 &&
      s.exclude.every((p) => typeof p === 'string' && safePath(p) === p),
  );
  check(
    Array.isArray(w.selected) &&
      w.selected.length <= ids.size &&
      w.selected.every((id) => ids.has(id)),
  );
  check(Array.isArray(w.saved) && w.saved.length <= 50);
  for (const entry of w.saved) {
    check(
      isRecord(entry) &&
        typeof entry.query === 'string' &&
        Number.isInteger(entry.threshold) &&
        entry.threshold >= 0 &&
        entry.threshold <= 100,
    );
    parseQuery(entry.query);
  }
  check(Array.isArray(w.bindings) && w.bindings.length <= 32);
  const roots = new Set<string>(),
    paths = new Map(w.sources.map((s) => [s.id, s.path]));
  for (const item of w.bindings) {
    check(
      isRecord(item) &&
        typeof item.root === 'string' &&
        safePath(item.root) === item.root &&
        !item.root.includes('/') &&
        !roots.has(item.root) &&
        typeof item.focus === 'boolean' &&
        ['granted', 'prompt', 'denied', 'reselect'].includes(item.permission) &&
        Array.isArray(item.members) &&
        item.members.length <= ids.size &&
        new Set(item.members).size === item.members.length &&
        item.members.every((id) => paths.get(id)?.startsWith(item.root + '/')),
    );
    roots.add(item.root);
  }
  check(isRecord(w.cameras));
  for (const [key, c] of Object.entries(w.cameras)) {
    check(
      VIEW_MODES.includes(key as ViewMode) &&
        isRecord(c) &&
        Object.keys(camera2D()).every((k) => coordinate(c[k as keyof CameraState])) &&
        c.zoom >= 0.01 &&
        c.zoom <= 20,
    );
  }
  check(Array.isArray(w.positions) && w.positions.length <= ids.size);
  const positioned = new Set();
  for (const [id, p] of w.positions) {
    check(
      ids.has(id) &&
        !positioned.has(id) &&
        isRecord(p) &&
        coordinate(p.x) &&
        coordinate(p.y) &&
        coordinate(p.z) &&
        typeof p.pinned === 'boolean',
    );
    positioned.add(id);
  }
  return w;
}
// Recovery is explicit. Do not retain settings, handle grants, derived data
// or an identifier from a damaged backup, even when its sources are intact.
export function recoverBackup(value: unknown): Workspace {
  check(
    isRecord(value) &&
      value.format === 'ripple' &&
      (value.version === 2 || value.version === 3) &&
      !('snapshot' in value) &&
      !('index' in value) &&
      Array.isArray(value.sources) &&
      value.sources.length > 0 &&
      value.sources.length <= limits.files,
  );
  const workspace = fresh('Recovered');
  workspace.sources = value.sources.map((s: unknown) => {
    check(
      isRecord(s) &&
        typeof s.id === 'string' &&
        typeof s.path === 'string' &&
        typeof s.text === 'string',
    );
    return { id: s.id, path: s.path, text: s.text };
  });
  validateSources(workspace.sources);
  return workspace;
}
export function capture(w: Workspace, c: WorkspaceController): Workspace {
  const cameras: Workspace['cameras'] = {};
  for (const [mode, view] of c.views) if (view.initialized) cameras[mode] = { ...view.camera };
  return {
    ...w,
    query: c.filter.query,
    threshold: c.filter.threshold,
    mode: c.mode,
    cameras,
    positions: Array.from(c.views.get('frontier')!.positions, ([id, p]) => [id, { ...p }]),
    selected: [...c.selected],
  };
}
export function applyView(w: Workspace, c: WorkspaceController) {
  c.mode = w.mode;
  for (const [mode, view] of c.views) {
    const camera = w.cameras[mode];
    if (camera) {
      view.camera = { ...camera };
      view.initialized = true;
    }
  }
  for (const [id, p] of w.positions)
    if (c.analysis.adjacency.has(id)) c.views.get('frontier')!.positions.set(id, { ...p });
  for (const id of w.selected) if (c.analysis.adjacency.has(id)) c.selected.add(id);
}
export function csv(rows: (string | number)[][]) {
  return rows
    .map((row) =>
      row
        .map((value) => {
          const raw = String(value);
          return (
            '"' + (/^[\s\p{Cc}]*[=+@\-]/u.test(raw) ? "'" : '') + raw.replaceAll('"', '""') + '"'
          );
        })
        .join(','),
    )
    .join('\r\n');
}
