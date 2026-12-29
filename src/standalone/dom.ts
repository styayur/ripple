const paths = {
  files: 'M4 3h16q1 0 1 1v16q0 1-1 1H4q-1 0-1-1V4q0-1 1-1M9 3v18',
  inspect: 'M4 3h16q1 0 1 1v16q0 1-1 1H4q-1 0-1-1V4q0-1 1-1M15 3v18',
  search: 'M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 1 1 13 0M16 16l5 5',
  add: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  close: 'M6 6l12 12M6 18L18 6',
  down: 'M6 9l6 6 6-6',
  right: 'M9 6l6 6-6 6',
  fit: 'M4 9V4h5M15 4h5v5m0 6v5h-5m-6 0H4v-5M10 12h4',
  focus: 'M12 2v4m10 6h-4m-6 10v-4M2 12h4m13 0a7 7 0 1 1-14 0 7 7 0 1 1 14 0',
  pin: 'M9 3h6l-1 6 4 4v2H6v-2l4-4zM12 15v6',
  folder: 'M3 6V4h7l2 3h9v12H3zM3 10h18',
  note: 'M5 3h9l5 5v13H5zM14 3v6h5M9 13h6m-6 4h4',
  save: 'M4 4h13l3 3v13H4zM8 4v6h8V4M8 20v-6h8v6',
  export: 'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',
  import: 'M12 16V4m-5 5 5-5 5 5M4 16v5h16v-5',
  settings: 'M4 6h6m4 0h6M4 12h10m4 0h2M4 18h2m4 0h10M10 4v4m7 2v4M7 16v4',
  info: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 11v5m0-9v.6',
  commands: 'M9 9V6a3 3 0 1 0-3 3h12a3 3 0 1 0-3-3v12a3 3 0 1 0 3-3H6a3 3 0 1 0 3 3z',
  trash: 'M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
  arrow: 'M5 12h14m-6-6 6 6-6 6',
  back: 'M19 12H5m6-6-6 6 6 6',
  book: 'M12 6Q6 3 2 5v14q5-2 10 1 5-3 10-1V5q-4-2-10 1v14',
  edit: 'M4 20l5-1L21 7l-4-4L5 15zM14 6l4 4',
  frontier:
    'M7 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0M22 5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0M16 18a3 3 0 1 1-6 0 3 3 0 1 1 6 0M7 7l10-2m-6 10L6 9m9 6 4-7',
  dense: 'M5 5h1m6 0h1m6 0h1M5 12h1m6 0h1m6 0h1M5 19h1m6 0h1m6 0h1',
  cluster: 'M12 8a5 5 0 1 1-10 0 5 5 0 1 1 10 0M22 15a5 5 0 1 1-10 0 5 5 0 1 1 10 0M6 8h2m8 7h2',
  galaxy: 'M18 12a6 6 0 1 1-12 0 6 6 0 1 1 12 0M21 6c4 5-16 17-18 12s16-17 18-12',
  refresh: 'M20 11A8 8 0 1 0 18 18M20 5v6h-6',
  check: 'M4 13l5 5L20 6',
};
export type Icon = keyof typeof paths;
export const $ = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as T;
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', cls = '') {
  const node = document.createElement(tag);
  node.className = cls;
  if (text) node.textContent = text;
  return node;
}
export function svg(key: Icon) {
  const ns = 'http://www.w3.org/2000/svg';
  const icon = document.createElementNS(ns, 'svg'),
    path = document.createElementNS(ns, 'path');
  icon.setAttribute('viewBox', '0 0 24 24');
  icon.setAttribute('aria-hidden', 'true');
  path.setAttribute('d', paths[key]);
  icon.append(path);
  return icon;
}
export function button(
  label: string,
  action: (e: MouseEvent) => void,
  icon?: Icon,
  only = false,
  cls = '',
) {
  const b = el('button', '', cls);
  if (icon) b.append(svg(icon));
  if (!only) b.append(el('span', label));
  b.setAttribute('aria-label', label);
  b.title = label;
  b.onclick = action;
  return b;
}
export function select<T extends string>(
  label: string,
  value: T,
  choices: [T, string][],
  change: (next: T) => void,
) {
  const field = el('label', label, 'row');
  const box = el('select');
  for (const [key, name] of choices) box.add(new Option(name, key));
  box.value = value;
  box.onchange = () => change(box.value as T);
  field.append(box);
  return field;
}
export function download(name: string, value: unknown) {
  const csv = typeof value === 'string';
  const url = URL.createObjectURL(
    new Blob([csv ? '\ufeff' + value : JSON.stringify(value)], {
      type: csv ? 'text/csv' : 'application/json',
    }),
  );
  const link = el('a');
  link.href = url;
  link.download = 'ripple-' + name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
