import { WorkspaceController } from '../workspace/workspace-controller';
import { createRenderer } from '../workspace/view-registry';
import { VIEW_MODES } from '../core/graph-model';
import type { GraphRenderer } from '../renderers/renderer-interface';
import { unpack } from '../documents/transfer';
import type { Result } from '../documents/transfer';
import type { Job } from '../documents/index.worker';
import { emptyCatalog } from '../documents/model';
import { safePath } from '../documents/import';
import type { Input } from '../documents/import';
import { fresh, applyView, capture, csv } from '../workspace/portable';
import type { Settings } from '../workspace/portable';
import { LocalStore } from './storage';
import { el, $, button, select, download, svg } from './dom';
import { dropped, selected, sample } from './files';
import { preview } from './reader';

import { scanFolder } from '../documents/folders';
import type { ReadDirectory } from '../documents/folders';
import type { Binding } from '../workspace/portable';
import { documents, graphJSON, sourceCSV } from '../documents/exchange';
const chinese = navigator.language.startsWith('zh');
let w = fresh(chinese ? '工作区' : 'Workspace', chinese ? 'zh' : 'en');
const t = (en: string, zh: string) => (w.settings.lang === 'zh' ? zh : en);
let catalog = emptyCatalog(),
  c = new WorkspaceController();
let store: LocalStore | undefined;
let renderer: GraphRenderer | undefined;
let endPreview: (() => void) | undefined;
let openReader = false,
  raw = false,
  showInspector = false;
const narrow = matchMedia('(max-width: 840px)');
let showFiles = !narrow.matches;
let saving = Promise.resolve(),
  busy = false;
let saveTimer = 0,
  queryTimer = 0,
  messageTimer = 0;
let page = 0;
const channel =
  typeof BroadcastChannel === 'function' ? new BroadcastChannel('ripple-refresh') : undefined;
const popup = $<HTMLDialogElement>('popup'),
  loading = $<HTMLDialogElement>('loading');
const query = $<HTMLInputElement>('query');
const range = el('input'),
  percent = el('output');
range.type = 'range';
range.min = '0';
range.max = '100';
const current = () => [...c.selected].at(-1);
function notice(message: unknown, permanent = false) {
  const bar = $('message');
  clearTimeout(messageTimer);
  bar.textContent = String(message).includes('QuotaExceeded')
    ? t(
        'Storage full. Export a backup and free space before retrying.',
        '本地存储空间不足。请先导出备份，清理空间后重试。',
      )
    : String(message);
  bar.hidden = !message;
  if (!permanent) messageTimer = window.setTimeout(() => (bar.hidden = true), 5000);
}
function saved() {
  $('save-state').textContent = store
    ? w.revision
      ? t('Saved locally', '已保存到本地')
      : t('Local only', '仅限本地')
    : t('Memory only · Export to keep', '临时模式 · 请导出备份');
}
function save() {
  clearTimeout(saveTimer);
  saveTimer = 0;
  if (!store || busy || !w.revision) return saving;
  const id = w.id;
  saving = saving
    .then(async () => {
      if (w.id !== id || !store) return;
      const next = capture(w, c);
      await store.change(next, 'save');
      w.revision++;
      saved();
    })
    .catch((error) => {
      $('save-state').textContent = t('Unsaved', '未保存');
      notice(error, true);
    });
  return saving;
}
function schedule() {
  if (busy || !w.revision || !store) return;
  clearTimeout(saveTimer);
  $('save-state').textContent = t('Saving…', '保存中…');
  saveTimer = window.setTimeout(() => void save(), 350);
}

let retained: Worker | undefined;
function discardWorker() {
  retained?.terminate();
  retained = undefined;
}
async function index(job: Job, drop?: DataTransfer, activate = false, folder?: ReadDirectory) {
  if (busy) return;
  busy = true;
  clearTimeout(saveTimer);
  clearTimeout(queryTimer);
  popup.close();
  notice('');
  const abort = new AbortController();
  const progress = el('progress'),
    count = el('span');
  const cancel = button(t('Cancel', '取消'), () => abort.abort(), 'close');
  loading.replaceChildren(
    el('h2', t('Indexing documents', '正在索引文档')),
    progress,
    count,
    cancel,
  );
  loading.oncancel = (event) => {
    event.preventDefault();
    abort.abort();
  };
  loading.showModal();
  let worker: Worker | undefined;
  try {
    const dropping = drop ? dropped(drop, abort.signal) : undefined;
    await saving;
    if (job.workspace.id === w.id) job.workspace.revision = w.revision;
    if (dropping) job.files = await dropping;
    if (folder)
      job.files = await scanFolder(folder, abort.signal, (n) => {
        count.textContent = String(n);
      });
    if (
      job.sync &&
      job.files &&
      !job.files.length &&
      !job.workspace.bindings.some((b) => b.root === job.sync!.root)
    )
      throw Error(t('No supported files', '没有可导入的文档'));
    abort.signal.throwIfAborted();
    const reuse =
      !!retained && job.previous === catalog && job.workspace.id === w.id && !job.backup;
    const result = await new Promise<Result | { recovery: typeof w }>((resolve, reject) => {
      if (!reuse) discardWorker();
      worker = retained ?? new Worker('./indexer.js');
      retained = undefined;
      abort.signal.addEventListener('abort', () => reject(abort.signal.reason), { once: true });
      worker.onerror = (event) => {
        event.preventDefault();
        reject(Error(t('Index worker unavailable', '索引线程不可用')));
      };
      worker.onmessageerror = () => reject(Error(t('Invalid index response', '索引响应无效')));
      worker.onmessage = ({ data }) => {
        if (data.packed) {
          try {
            resolve(unpack(data));
          } catch (error) {
            reject(error);
          }
          return;
        }
        if (data.patch) {
          const docs = new Map(catalog.docs),
            refs = new Map(catalog.refs);
          for (const [i, id] of data.affected.entries()) {
            docs.set(id, data.docs[i]);
            refs.set(id, data.refs[i]);
          }
          const changed = new Map<string, (typeof w.sources)[number]>(
            data.sources.map((s: (typeof w.sources)[number]) => [s.id, s]),
          );
          const sources = w.sources.map((s) => {
            const item = changed.get(s.id);
            changed.delete(s.id);
            // A changed heading also invalidates its referring rows. Their
            // source bytes need no write when only the diagnostics changed.
            return item && (item.path !== s.path || item.text !== s.text) ? item : s;
          });
          sources.push(...changed.values());
          const replacements = new Map<string, (typeof catalog.snapshot.nodes)[number]>(
            data.nodes.map((n: (typeof catalog.snapshot.nodes)[number]) => [n.id, n]),
          );
          const nodes = catalog.snapshot.nodes.map((n) => replacements.get(n.id) ?? n);
          resolve({
            workspace: { ...job.workspace, sources },
            catalog: {
              docs,
              refs,
              affected: data.affected,
              changed: data.changed,
              duplicates: data.duplicates,
              topologyChanged: false,
              snapshot: {
                ...catalog.snapshot,
                nodes,
                revision: data.revision,
                updatedAt: data.updatedAt,
              },
            },
            analysis: c.analysis,
          });
          return;
        }
        if (data.unchanged || data.identical) {
          resolve(data);
          return;
        }
        if (data.error) reject(Error(data.error));
        else if ('done' in data) {
          count.textContent = data.done + (data.total ? ' / ' + data.total : '');
          if (data.total) {
            progress.max = data.total;
            progress.value = data.done;
          }
        } else resolve(data);
      };
      const previous = job.previous;
      worker.postMessage(
        reuse
          ? {
              ...job,
              previous: undefined,
              reuse,
              workspace: {
                ...job.workspace,
                ...(job.files ? { sources: [] } : {}),
                positions: job.files ? [] : job.workspace.positions,
              },
            }
          : previous
            ? { ...job, previous: { ...emptyCatalog(), docs: previous.docs } }
            : job,
      );
    });
    const keep = () => {
      if (worker && w.sources.length >= 1000) {
        worker.onmessage = null;
        worker.onmessageerror = null;
        worker.onerror = () => discardWorker();
        retained = worker;
        worker = undefined;
      }
    };
    if ('recovery' in result) {
      abort.signal.throwIfAborted();
      loading.close();
      dialog(t('Damaged workspace backup', '工作区备份已损坏'));
      popup.append(
        el(
          'p',
          t(
            'The documents passed validation. Recover a separate copy without view settings or folder access.',
            '原文已通过校验。可恢复到独立副本，不保留视图设置或目录权限。',
          ),
        ),
        button(
          t('Recover sources in a new workspace', '将原文恢复到新工作区'),
          () => void index({ workspace: result.recovery }),
          'refresh',
        ),
      );
      return;
    }
    if ('unchanged' in result) {
      // An identical import on a replacement worker returned before caching.
      if (reuse) keep();
      notice(t('Already imported', '已导入') + ' · ' + result.unchanged);
      return true;
    }
    const next = result.workspace;
    if (job.files && job.previous) next.positions = job.workspace.positions;
    const stable = result.analysis === c.analysis;
    const controller = stable ? c : new WorkspaceController();
    const settings = next.settings;
    if (!stable) {
      controller.coloring = settings.color;
      controller.minWeight = settings.weight;
      controller.relation = settings.relation;
      controller.filter = { query: next.query, threshold: next.threshold, strategy: 'strict' };
      controller.update(result.catalog.snapshot, result.analysis);
      applyView(next, controller);
    }
    const normalized = stable ? next : capture(next, controller);
    abort.signal.throwIfAborted();
    cancel.disabled = true;
    loading.oncancel = (e) => e.preventDefault();
    if (store) {
      await store.change(
        normalized,
        activate ? 'activate' : 'replace',
        stable && w.id === normalized.id ? w.sources : undefined,
      );
      if (!activate) normalized.revision++;
    }
    if (stable) controller.update(result.catalog.snapshot, result.analysis);
    else {
      renderer?.dispose();
      renderer = undefined;
      c.dispose();
      c = controller;
    }
    w = normalized;
    catalog = result.catalog;
    keep();
    page = 0;
    showInspector = !!current();
    openReader = false;
    if (narrow.matches) showFiles = false;
    if (job.files || job.previous) channel?.postMessage(w.id);
    if (stable) {
      refresh();
      saved();
    } else render();
    if (result.diff) {
      const d = result.diff;
      notice(
        [
          t('Added', '新增') + ' ' + d.added,
          t('Edited', '修改') + ' ' + d.updated,
          t('Moved', '移动') + ' ' + d.moved,
          t('Removed', '删除') + ' ' + d.removed,
        ].join(' · '),
      );
    } else if (job.files)
      notice(
        t('Updated', '已更新') +
          ' ' +
          catalog.changed +
          ' · ' +
          t('Duplicates', '重复') +
          ' ' +
          catalog.duplicates,
      );
    return true;
  } catch (error) {
    if (!abort.signal.aborted) notice(error, true);
  } finally {
    worker?.terminate();
    loading.close();
    busy = false;
  }
}
function update(files?: Input[], drop?: DataTransfer) {
  const workspace = capture(w, c);
  if (!workspace.revision && !workspace.sources.length) workspace.name = t('My notes', '我的笔记');
  return index({ workspace, previous: catalog, ...(files ? { files } : {}) }, drop);
}
function dialog(title: string) {
  const top = el('div', '', 'heading');
  top.append(
    el('h2', title),
    button(t('Close', '关闭'), () => popup.close(), 'close', true),
  );
  popup.replaceChildren(top);
  if (!popup.open) popup.showModal();
  top.querySelector('button')!.focus();
}
function promptName(name: string, done: (value: string) => void) {
  dialog(t('Workspace name', '工作区名称'));
  const field = el('input');
  field.value = name;
  field.maxLength = 100;
  field.required = true;
  field.setAttribute('aria-label', t('Name', '名称'));
  const submit = () => {
    if (field.value.trim()) {
      popup.close();
      done(field.value.trim());
    }
  };
  field.onkeydown = (e) => {
    if (e.key === 'Enter') submit();
  };
  popup.append(field, button(t('Save', '保存'), submit, 'check', false, 'primary'));
  field.select();
}
function confirmDelete(title: string, run: () => void) {
  dialog(t('Permanently delete?', '确认永久删除？'));
  popup.append(
    el('p', title),
    el(
      'p',
      t(
        'This removes the local copy. Original files stay untouched.',
        '将删除本地副本，原始文件保持不变。',
      ),
    ),
    button(
      t('Delete', '删除'),
      () => {
        popup.close();
        run();
      },
      'trash',
      false,
      'danger',
    ),
  );
}
async function removeWorkspace() {
  discardWorker();
  clearTimeout(saveTimer);
  await saving;
  if (store && w.revision) await store.change(w, 'delete');
  for (const b of w.bindings) sessionFolders.delete(folderKey(b.root));
  channel?.postMessage(w.id);
  renderer?.dispose();
  renderer = undefined;
  c.dispose();
  c = new WorkspaceController();
  catalog = emptyCatalog();
  w = fresh(t('Workspace', '工作区'), w.settings.lang);
  showInspector = false;
  render();
}
async function switchTo(id: string) {
  if (!store) return;
  await save();
  let workspace;
  try {
    workspace = await store.load(id);
  } catch (error) {
    dialog(t('Cannot open workspace', '无法打开工作区'));
    popup.append(
      el('p', String(error)),
      button(
        t('Recover sources in a new workspace', '将原文恢复到新工作区'),
        () => guard(store!.recover(id).then((workspace) => index({ workspace }))),
        'refresh',
      ),
    );
    return;
  }
  await index({ workspace }, undefined, true);
}
function guard(promise: Promise<unknown>) {
  void promise.catch((error) => notice(error, true));
}
async function workspaces() {
  dialog(t('Workspaces', '工作区'));
  popup.append(
    button(
      t('New workspace', '新建工作区'),
      () =>
        promptName('', (name) =>
          guard(save().then(() => index({ workspace: fresh(name, w.settings.lang) }))),
        ),
      'add',
    ),
    button(
      t('Restore backup', '恢复备份'),
      () => {
        popup.close();
        $('backup').click();
      },
      'import',
    ),
  );
  if (w.revision || w.sources.length) {
    popup.append(
      button(
        t('Rename', '重命名'),
        () =>
          promptName(w.name, (name) => {
            w.name = name;
            header();
            void save();
          }),
        'edit',
      ),
      button(
        t('Back up workspace', '备份工作区'),
        () => download('workspace.json', capture(w, c)),
        'save',
      ),
      button(
        t('Delete workspace', '删除工作区'),
        () => confirmDelete(w.name, () => guard(removeWorkspace())),
        'trash',
        false,
        'danger',
      ),
    );
  }
  popup.append(
    button(t('Commands', '命令面板'), commands, 'commands'),
    button(t('Information', '使用说明'), help, 'info'),
  );
  if (store) {
    const list = el('div', '', 'entries');
    popup.append(list);
    for (const item of await store.list()) {
      const b = button(
        item.name,
        () => guard(switchTo(item.id)),
        item.id === w.id ? 'check' : 'folder',
      );
      list.append(b);
    }
  }
}
const picker = (
  window as Window & { showDirectoryPicker?: (o: { mode: 'read' }) => Promise<ReadDirectory> }
).showDirectoryPicker;
const sessionFolders = new Map<string, ReadDirectory>();
const folderKey = (root: string) => w.id + '/' + root;
async function syncFolder(binding?: Binding, auto = false, reselect = false) {
  if (busy) return;
  const id = w.id;
  let folder: ReadDirectory | undefined;
  if (binding && !reselect) {
    folder =
      sessionFolders.get(folderKey(binding.root)) ??
      ((await store?.handle(id, binding.root)) as ReadDirectory | undefined);
    if (folder) {
      let permission = await folder.queryPermission({ mode: 'read' });
      if (permission !== 'granted' && !auto)
        permission = await folder.requestPermission({ mode: 'read' });
      if (id !== w.id) return;
      if (permission !== 'granted') {
        binding.permission = permission;
        schedule();
        notice(
          t('Folder access expired. Reselect to reconnect.', '目录授权失效，请重新选择目录。'),
          true,
        );
        return;
      }
    }
  }
  if (!folder) {
    if (auto) {
      if (binding) {
        binding.permission = 'reselect';
        schedule();
      }
      return;
    }
    if (!picker) {
      const input = el('input');
      input.type = 'file';
      input.multiple = true;
      input.setAttribute('webkitdirectory', '');
      input.onchange = () => {
        const files = selected(input.files!);
        if (!files.length) {
          notice(t('No supported files. Local copies kept.', '没有可导入文件，已保留本地副本。'));
          return;
        }
        const root = safePath(files[0]!.path).split('/')[0]!;
        if (w.id !== id || !validFolder(root, binding)) return;
        void index({
          workspace: capture(w, c),
          previous: catalog,
          files,
          sync: { root, permission: 'reselect' },
        });
      };
      input.click();
      return;
    }
    try {
      folder = await picker.call(window, { mode: 'read' });
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return;
      throw e;
    }
  }
  const root = safePath(folder.name);
  if (id !== w.id || busy || !validFolder(root, binding)) return;
  const success = await index(
    { workspace: capture(w, c), previous: catalog, sync: { root, permission: 'granted' } },
    undefined,
    false,
    folder,
  );
  if (success && id === w.id) {
    sessionFolders.set(folderKey(root), folder);
    if (auto) return;
    try {
      await store?.remember(id, root, folder);
    } catch {
      const b = w.bindings.find((item) => item.root === root);
      if (b) b.permission = 'reselect';
      schedule();
      notice(t('Reselect this folder after reload.', '下次打开时请重新选择目录。'));
    }
  }
}
function validFolder(root: string, binding?: Binding) {
  if (binding ? binding.root !== root : w.bindings.some((b) => b.root === root)) {
    notice(
      t(
        'Use a distinct root name or reselect the matching folder.',
        '请使用不同的根目录名，或重新选择对应目录。',
      ),
      true,
    );
    return false;
  }
  return true;
}
function folders() {
  dialog(t('Local folders', '本地目录'));
  popup.append(
    el(
      'p',
      t(
        'Read-only scans. A completed refresh removes missing local copies. No background file watcher.',
        '只读扫描。刷新完成后移除已消失文件的本地副本。没有后台文件监听。',
      ),
    ),
    button(t('Bind folder', '绑定目录'), () => guard(syncFolder()), 'folder'),
  );
  for (const b of w.bindings) {
    const focus = el('input');
    focus.type = 'checkbox';
    focus.checked = b.focus;
    const label = el('label', t('Check on focus', '回到页面时检查'), 'row');
    label.append(focus);
    focus.onchange = () => {
      b.focus = focus.checked;
      schedule();
    };
    const status = {
      granted: t('Granted', '已授权'),
      denied: t('Denied', '已拒绝'),
      prompt: t('Ask again', '需重新授权'),
      reselect: t('Reselect', '需重选'),
    };
    popup.append(
      el('h3', b.root + ' · ' + b.members.length + ' · ' + status[b.permission]),
      button(t('Refresh', '刷新') + ' ' + b.root, () => guard(syncFolder(b)), 'refresh'),
      button(
        t('Reselect', '重新选择') + ' ' + b.root,
        () => guard(syncFolder(b, false, true)),
        'folder',
      ),
      label,
      button(
        t('Disconnect', '断开') + ' ' + b.root,
        () => {
          sessionFolders.delete(folderKey(b.root));
          if (store) guard(store.remember(w.id, b.root));
          w.bindings = w.bindings.filter((item) => item !== b);
          schedule();
          folders();
        },
        'close',
      ),
    );
  }
}
let scanning = false;
window.addEventListener('focus', () => {
  if (scanning || busy || popup.open || !w.bindings.some((b) => b.focus)) return;
  const id = w.id;
  scanning = true;
  guard(
    (async () => {
      try {
        for (const b of w.bindings)
          if (b.focus && w.id === id && !popup.open && !busy) await syncFolder(b, true);
      } finally {
        scanning = false;
      }
    })(),
  );
});
function importDialog() {
  dialog(t('Import documents', '导入文档'));
  popup.append(
    button(
      t('Markdown, TXT, HTML, PDF or ZIP', 'Markdown、TXT、HTML、PDF 或 ZIP'),
      () => {
        popup.close();
        $('documents').click();
      },
      'note',
    ),
  );
  popup.append(
    button(
      t('Import source JSON or CSV into a new workspace', '将原文 JSON 或 CSV 导入新工作区'),
      () => {
        const input = el('input');
        input.type = 'file';
        input.accept = '.json,.csv';
        input.onchange = () => {
          const collection = input.files?.[0];
          if (collection)
            guard(
              save().then(() =>
                index({ workspace: fresh(t('Imported', '已导入'), w.settings.lang), collection }),
              ),
            );
        };
        input.click();
      },
      'import',
    ),
  );
  popup.append(button(t('Local folders', '本地目录'), folders, 'folder'));
  if ('webkitdirectory' in $('folder'))
    popup.append(
      button(
        t('Choose folder', '选择文件夹'),
        () => {
          popup.close();
          $('folder').click();
        },
        'folder',
      ),
    );
  popup.append(
    el(
      'p',
      t(
        'Matching paths update existing notes. A folder keeps its top directory. Files stay on this device.',
        '同路径文件将更新原文档。文件夹保留顶级目录。数据只保存在本设备。',
      ),
    ),
  );
}
function settingsDialog() {
  dialog(t('Graph settings', '图谱设置'));
  const s = structuredClone(w.settings);
  const threshold = el('input');
  threshold.type = 'number';
  threshold.min = '1';
  threshold.max = '10000';
  threshold.value = String(s.weight);
  const weight = el('label', t('Minimum link weight', '最小链接权重'), 'row');
  weight.append(threshold);
  const body = el('input');
  body.type = 'checkbox';
  body.checked = s.body;
  const bodyLabel = el('label', t('Index body text', '索引正文'), 'row');
  bodyLabel.append(body);
  const exclusions = el('textarea');
  exclusions.rows = 3;
  exclusions.value = s.exclude.join('\n');
  exclusions.placeholder = 'Archive/\nDrafts/Note.md';
  const excluded = el('label', t('Exclude paths, one per line', '排除路径，每行一条'));
  excluded.append(exclusions);
  const advanced = el('details');
  advanced.append(el('summary', t('Inferred relations and weights', '推断关系与权重')));
  const infer = el('input');
  infer.type = 'checkbox';
  infer.checked = s.inferred;
  const label = el(
    'label',
    t(
      'Shared tags and metadata. Text similarity needs body indexing.',
      '共享标签和元数据。文本相似度需开启正文索引。',
    ),
    'row',
  );
  label.append(infer);
  advanced.append(label);
  const weights = new Map<keyof Settings['weights'], HTMLInputElement>();
  for (const [key, name] of [
    ['markdown', t('Direct links', '直接引用')],
    ['wiki', 'WikiLink'],
    ['tag', t('Tag', '标签')],
    ['metadata', t('Property', '元数据')],
    ['similarity', t('Text similarity', '文本相似度')],
  ] as const) {
    const row = el('label', name, 'row'),
      field = el('input');
    field.type = 'number';
    field.value = String(s.weights[key]);
    field.min = '1';
    field.max = '100';
    field.required = true;
    row.append(field);
    advanced.append(row);
    weights.set(key, field);
  }
  const error = el('p', '', 'danger');
  popup.append(
    select<Settings['theme']>(
      t('Theme', '主题'),
      s.theme,
      [
        ['light', t('Light', '浅色')],
        ['dark', t('Dark', '深色')],
        ['system', t('System', '跟随系统')],
      ],
      (v) => (s.theme = v),
    ),
    select<Settings['lang']>(
      'Language / 语言',
      s.lang,
      [
        ['en', 'English'],
        ['zh', '简体中文'],
      ],
      (v) => (s.lang = v),
    ),
    select<Settings['color']>(
      t('Color by', '着色依据'),
      s.color,
      [
        ['folder', t('Folder', '文件夹')],
        ['tag', t('First tag', '首个标签')],
        ['property', t('First property', '首个属性')],
        ['type', t('File type', '文件类型')],
        ['community', t('Community', '社区')],
      ],
      (v) => (s.color = v),
    ),
    select<Settings['relation']>(
      t('Links', '链接'),
      s.relation,
      [
        ['all', t('All', '全部')],
        ['markdown', 'Markdown'],
        ['wiki', 'WikiLink'],
        ['explicit', t('Direct links', '直接引用')],
        ['tag', t('Inferred · tag', '推断 · 标签')],
        ['metadata', t('Inferred · property', '推断 · 元数据')],
        ['similarity', t('Inferred · similarity', '推断 · 相似度')],
      ],
      (v) => (s.relation = v),
    ),
    weight,
    bodyLabel,
    excluded,
    advanced,
    error,
    button(
      t('Apply', '应用'),
      () => {
        try {
          s.body = body.checked;
          s.inferred = infer.checked;
          for (const [key, field] of weights) {
            if (!field.checkValidity()) throw Error(t('Use weights 1–100', '权重范围为 1 到 100'));
            s.weights[key] = Number(field.value);
          }
          if (['tag', 'metadata', 'similarity'].includes(s.relation) && !s.inferred)
            throw Error(t('Enable inferred relations first.', '请先开启推断关系。'));
          if (s.relation === 'similarity' && !s.body)
            throw Error(t('Enable body indexing first.', '请先开启正文索引。'));
          s.weight = Number(threshold.value);
          if (!threshold.checkValidity() || !s.weight)
            throw Error(t('Use 1–10000', '请输入 1 到 10000'));
          s.exclude = exclusions.value
            .split('\n')
            .filter(Boolean)
            .map((p) => safePath(p.replace(/\/$/, '')));
          if (s.exclude.length > 128) throw Error(t('128 paths maximum', '最多 128 条路径'));
          popup.close();
          if (
            w.settings.body !== s.body ||
            w.settings.inferred !== s.inferred ||
            JSON.stringify(w.settings.weights) !== JSON.stringify(s.weights) ||
            w.settings.exclude.join('\n') !== s.exclude.join('\n')
          ) {
            void index({ workspace: { ...capture(w, c), settings: s }, previous: catalog });
            return;
          }
          w.settings = s;
          c.style(s.color, s.weight, s.relation);
          render();
          schedule();
        } catch (reason) {
          error.textContent = String(reason);
        }
      },
      'check',
      false,
      'primary',
    ),
  );
}
function exportGraph() {
  dialog(t('Export graph', '导出图谱'));
  const { nodes, edges } = catalog.snapshot;
  popup.append(
    button('JSON', () => download('graph.json', graphJSON(catalog)), 'export'),
    button(
      t('Source JSON (includes text)', '原文 JSON（含正文）'),
      () => download('sources.json', documents(catalog)),
      'export',
    ),
    button(
      t('Source CSV (includes text)', '原文 CSV（含正文）'),
      () => download('sources.csv', sourceCSV([...catalog.docs.values()])),
      'export',
    ),
    button(
      t('Query results', '查询结果'),
      () =>
        download(
          'results.json',
          c.visible.scores
            .filter((s) => c.visible.ids.has(s.id))
            .sort((a, b) => b.total - a.total)
            .map((s) => ({
              version: 1,
              id: s.id,
              score: s.total,
              reasons: s.reasons,
              query: c.filter.query,
            })),
        ),
      'export',
    ),
    button(
      t('Documents CSV', '文档 CSV'),
      () =>
        download(
          'documents.csv',
          csv([['id', 'path', 'title'], ...nodes.map((n) => [n.id, n.path!, n.title])]),
        ),
      'export',
    ),
    button(
      t('Links CSV', '链接 CSV'),
      () =>
        download(
          'links.csv',
          csv([
            ['id', 'source', 'target', 'format', 'weight', 'inferred', 'confidence', 'explanation'],
            ...edges.map((e) => [
              e.id!,
              e.source,
              e.target,
              e.inference?.type ?? e.formats!.join('|'),
              e.weight!,
              String(!!e.inference),
              e.inference?.confidence ?? 1,
              e.inference?.explanation ?? 'Document reference',
            ]),
          ]),
        ),
      'export',
    ),
  );
}
function help() {
  dialog('Ripple · 0.4.1');
  const space = el('p');
  popup.append(
    el(
      'p',
      t(
        'Search by title:, alias:, tag:, path: or content:. Use quotes for phrases and - to exclude. Body search is optional.',
        '可用 title:、alias:、tag:、path: 或 content: 查询。双引号匹配短语，减号排除词项。正文索引需开启。',
      ),
    ),
    el(
      'p',
      t(
        'Use / to search, Enter to locate, Ctrl K for commands, Ctrl S to save. Ctrl-click to select two nodes and trace a path. Drag to pan or pin a Frontier node. In Galaxy, drag to orbit and right-drag to pan.',
        '按 / 搜索，回车定位，Ctrl K 打开命令，Ctrl S 保存。按住 Ctrl 选两个节点查看路径。拖动平移或固定 Frontier 节点。Galaxy 左键旋转、右键平移。',
      ),
    ),
    el(
      'p',
      t(
        'Up to 50,000 documents, 2 MiB each, 64 MiB total. Local copies in this browser. Delete a workspace to clear its data.',
        '最多 50,000 个文件，每个 2 MiB，合计 64 MiB。文档副本保存在本地浏览器，删除工作区可清理。',
      ),
    ),
    space,
  );
  if (navigator.storage?.estimate)
    guard(
      navigator.storage.estimate().then(({ usage, quota }) => {
        space.textContent =
          t('Origin storage', '本站存储') +
          ' · ' +
          ((usage ?? 0) / 1048576).toFixed(1) +
          ' / ' +
          Math.round((quota ?? 0) / 1048576) +
          ' MiB';
      }),
    );
}
function searches() {
  dialog(t('Saved searches', '常用查询'));
  const run = (text: string, threshold = 50) => {
    popup.close();
    query.value = text;
    range.value = String(threshold);
    filter();
    query.focus();
  };
  if (c.filter.query)
    popup.append(
      button(
        t('Save current query', '保存当前查询'),
        () => {
          const { query, threshold } = c.filter;
          if (w.saved.length >= 50) {
            notice(t('50 searches maximum', '最多保存 50 项'));
            return;
          }
          if (!w.saved.some((s) => s.query === query && s.threshold === threshold))
            w.saved.push({ query, threshold });
          schedule();
          searches();
        },
        'save',
      ),
    );
  for (const item of w.saved) {
    const row = el('div', '', 'row');
    row.append(
      button(
        item.query + ' · ' + item.threshold + '%',
        () => run(item.query, item.threshold),
        'right',
      ),
      button(
        t('Forget ', '移除 ') + item.query,
        () => {
          w.saved = w.saved.filter((s) => s !== item);
          schedule();
          searches();
        },
        'trash',
        true,
      ),
    );
    popup.append(row);
  }
  for (const [q, label] of [
    ['is:orphan', t('Isolated documents', '孤立文档')],
    ['is:broken', t('Broken links', '断裂链接')],
    ['is:duplicate', t('Duplicate names', '同名文档')],
  ] as const)
    popup.append(button(label, () => run(q), 'search'));
  popup.append(
    el(
      'p',
      t(
        'Try +tag:coast +title:"Tidal pools", link:Reef or title:=Estuaries. Use - to exclude.',
        '示例 +tag:coast +title:"Tidal pools"、link:Reef 或 title:=Estuaries。用 - 排除。',
      ),
    ),
  );
}
function commands() {
  dialog(t('Commands', '命令面板'));
  const field = el('input');
  field.placeholder = t('Find a command', '查找命令');
  field.setAttribute('aria-label', field.placeholder);
  const list = el('div', '', 'entries');
  popup.append(field, list);
  field.focus();
  const actions: [string, () => void][] = [
    [t('Import documents', '导入文档'), importDialog],
    [t('Local folders', '本地目录'), folders],
    [t('Saved searches', '常用查询'), searches],
    [t('Open sample in new workspace', '在新工作区打开示例'), openSample],
    [t('Workspaces', '工作区'), () => guard(workspaces())],
    [t('Save workspace', '保存工作区'), () => void save()],
    [t('Back up workspace', '备份工作区'), () => download('workspace.json', capture(w, c))],
    [t('Export graph', '导出图谱'), exportGraph],
    [t('Rebuild index', '重建索引'), () => void index({ workspace: capture(w, c) })],
    [t('Graph settings', '图谱设置'), settingsDialog],
    [
      t('Reset camera', '重置相机'),
      () => {
        renderer?.reset();
        schedule();
      },
    ],
    [t('Show shortcuts and storage', '快捷键与存储'), help],
    ...VIEW_MODES.map((m): [string, () => void] => [m, () => mode(m)]),
  ];
  for (const [title, action] of actions)
    list.append(
      button(title, () => {
        popup.close();
        action();
      }),
    );
  field.oninput = () =>
    list
      .querySelectorAll('button')
      .forEach((b) => (b.hidden = !b.title.toLowerCase().includes(field.value.toLowerCase())));
  field.onkeydown = (e) => {
    if (e.key === 'Enter')
      list.querySelector('button:not([hidden])')?.dispatchEvent(new MouseEvent('click'));
  };
}
function openSample() {
  const workspace = fresh(t('Ocean atlas', '海洋图集'), w.settings.lang);
  workspace.settings.theme = w.settings.theme;
  guard(save().then(() => index({ workspace, files: sample() })));
}
function header() {
  document.documentElement.lang = t('en', 'zh-CN');
  document.documentElement.dataset.theme = w.settings.theme;
  document.title = 'Ripple — ' + w.name;
  $('workspace').replaceChildren(
    button(
      t('Toggle documents', '切换文档栏'),
      () => {
        showFiles = !showFiles;
        if (narrow.matches && showFiles) showInspector = false;
        panels();
      },
      'files',
      true,
    ),
    button(w.name, () => guard(workspaces()), 'down', false, 'workspace-name'),
  );
  query.placeholder = t('Search documents…', '搜索文档…');
  query.setAttribute('aria-label', query.placeholder);
  $('tools').replaceChildren(
    button(t('Import', '导入'), importDialog, 'add', false, 'primary'),
    button(t('Commands', '命令面板'), commands, 'commands', true, 'secondary'),
    button(t('Graph settings', '图谱设置'), settingsDialog, 'settings', true),
    button(t('Information', '使用说明'), help, 'info', true, 'secondary'),
    button(
      t('Toggle inspector', '切换检查器'),
      () => {
        showInspector = !showInspector;
        if (narrow.matches) showFiles = false;
        panels();
        inspect();
      },
      'inspect',
      true,
    ),
  );
  $('library-head').replaceChildren(
    el('h2', t('Documents', '文档')),
    button(t('Saved searches', '常用查询'), searches, 'search', true),
    button(
      t('Hide documents', '隐藏文档栏'),
      () => {
        showFiles = false;
        panels();
      },
      'files',
      true,
    ),
  );
  $('grip').setAttribute('aria-label', t('Resize inspector', '调整检查器宽度'));
  $('camera').replaceChildren(
    ...(
      [
        ['add', t('Zoom in', '放大'), () => renderer?.zoom(1.25)],
        ['minus', t('Zoom out', '缩小'), () => renderer?.zoom(0.8)],
        ['fit', t('Fit graph', '适应画布'), () => renderer?.fit()],
      ] as const
    ).map(([icon, name, action]) =>
      button(
        name,
        () => {
          action();
          schedule();
        },
        icon,
        true,
      ),
    ),
  );
  const name = t('Relevance', '相关度');
  range.setAttribute('aria-label', name);
  $('threshold').replaceChildren(el('span', name), range, percent);
}
function panels() {
  $('library').hidden = !showFiles;
  $('inspector').hidden = !showInspector;
}
function mode(next: typeof c.mode) {
  c.setMode(next);
  notice('');
  mount();
  inspect();
  schedule();
}
function mount() {
  renderer?.dispose();
  renderer = undefined;
  $('modebar').replaceChildren(
    ...VIEW_MODES.map((m) => {
      const b = button(m.charAt(0).toUpperCase() + m.slice(1), () => mode(m), m);
      b.setAttribute('aria-pressed', String(m === c.mode));
      return b;
    }),
  );
  if (!catalog.docs.size) return;
  try {
    renderer = createRenderer(c.mode, c, {
      layoutWorker: () => new Worker('./layout.js'),
      label:
        c.mode + t(' graph. Use the document list to navigate.', ' 图谱。可通过文档列表进行导航。'),
      pick: (id, multi) => pick(id, multi, false),
      open: () => {},
      notice: (message) => notice(message, true),
      error: (message) => notice(message, true),
    });
    renderer.mount($('surface'));
  } catch (error) {
    renderer?.dispose();
    renderer = undefined;
    notice(error, true);
  }
}
function pick(id: string, multi = false, focus = true, reader = false, anchor?: string) {
  c.select(id, multi);
  showInspector = true;
  openReader = reader;
  raw = false;
  if (narrow.matches) showFiles = false;
  panels();
  renderer?.update();
  if (focus) renderer?.focus(id);
  $('files')
    .querySelectorAll<HTMLButtonElement>('[data-id]')
    .forEach((b) => b.setAttribute('aria-pressed', String(c.selected.has(b.dataset.id!))));
  inspect(anchor);
  schedule();
}
function inspect(anchor?: string) {
  endPreview?.();
  endPreview = undefined;
  const area = $('details');
  area.replaceChildren();
  area.scrollTop = 0;
  if (!showInspector) return;
  const id = current(),
    doc = id ? catalog.docs.get(id) : undefined;
  const top = el('div', '', 'heading');
  top.append(
    el('h2', openReader ? t('Reader', '阅读器') : t('Inspector', '检查器')),
    button(
      t('Close inspector', '关闭检查器'),
      () => {
        showInspector = false;
        panels();
        inspect();
      },
      'close',
      true,
    ),
  );
  area.append(top);
  if (!doc || !id) {
    area.append(el('p', t('Select a document to explore its links.', '选择文档查看关联。')));
    return;
  }
  const path = el('small', doc.path);
  area.append(path, el('h1', doc.title));
  const row = el('div', '', 'actions');
  area.append(row);
  if (openReader) {
    row.append(
      button(
        t('Inspector', '检查器'),
        () => {
          openReader = false;
          inspect();
        },
        'back',
      ),
      button(
        raw ? t('Preview', '预览') : t('Source', '原文'),
        () => {
          raw = !raw;
          inspect();
        },
        'note',
      ),
    );
    const content = el(raw ? 'pre' : 'article', raw ? doc.text : '');
    area.append(content);
    if (!raw)
      endPreview = preview(
        content,
        doc,
        catalog.refs.get(id)!,
        (target) => pick(target.id!, false, true, true, target.anchor),
        anchor,
      );
    return;
  }
  row.append(
    button(
      t('Read', '阅读'),
      () => {
        openReader = true;
        raw = false;
        inspect();
      },
      'book',
      false,
      'primary',
    ),
    button(
      t('Focus', '聚焦'),
      () => {
        renderer?.focus(id);
        schedule();
      },
      'focus',
      true,
    ),
  );
  if (c.mode === 'frontier')
    row.append(
      button(
        c.views.get('frontier')!.positions.get(id)?.pinned
          ? t('Unpin', '取消固定')
          : t('Pin', '固定'),
        () => {
          renderer?.pin(id);
          schedule();
          inspect();
        },
        'pin',
        true,
      ),
    );
  row.append(
    button(
      t('Select community', '选中社区'),
      () => {
        c.selectCommunity(id);
        refresh();
        schedule();
      },
      'cluster',
      true,
    ),
    button(
      t('Delete document', '删除文档'),
      () =>
        confirmDelete(doc.path, () => {
          const workspace = capture(w, c);
          workspace.sources = workspace.sources.filter((s) => s.id !== id);
          workspace.bindings = workspace.bindings.map((b) => ({
            ...b,
            members: b.members.filter((m) => m !== id),
          }));
          void index({ workspace, previous: catalog });
        }),
      'trash',
      true,
    ),
  );
  if (doc.tags.length) area.append(el('p', doc.tags.map((x) => '#' + x).join('  '), 'tags'));
  if (c.selected.size > 1) area.append(el('p', c.selected.size + t(' selected', ' 个已选节点')));
  if (c.selected.size === 2) {
    const [a, b] = [...c.selected];
    row.after(
      button(
        t('Shortest path', '最短路径'),
        () => {
          if (!c.trace(a!, b!).length) notice(t('No visible path', '没有可见路径'));
          renderer?.update();
          inspect();
        },
        'frontier',
      ),
    );
    for (const item of c.route)
      area.append(button(catalog.docs.get(item)!.title, () => pick(item), 'right'));
  }
  const score = c.visible.scores.find((s) => s.id === id);
  if (!c.visible.emptyQuery && score) {
    area.append(
      el('h3', t('Relevance', '相关度') + ' · ' + (score.total * 100).toFixed(1) + '%'),
      el('p', score.reasons.join(' · ')),
      el(
        'small',
        t('Lexical / proximity / degree', '词项 / 邻近 / 度数') +
          ' ' +
          [score.lexical, score.proximity, score.degree].map((v) => v.toFixed(2)).join(' / '),
      ),
    );
  }
  const edges = c.connections(id);
  area.append(el('h3', t('Connections', '关联') + ' · ' + edges.length));
  for (const e of edges.slice(0, 200)) {
    const out = e.source === id,
      other = out ? e.target : e.source;
    const b = button(
      catalog.docs.get(other)!.title,
      (event) => pick(other, event.ctrlKey || event.metaKey),
      e.inference ? 'cluster' : out ? 'arrow' : 'back',
      false,
      'connection',
    );
    b.title = catalog.docs.get(other)!.path;
    b.append(
      el(
        'small',
        e.inference
          ? t('Inferred', '推断') +
              ' · ' +
              e.inference.explanation +
              ' · ' +
              Math.round(e.inference.confidence * 100) +
              '%'
          : e
              .formats!.map((type) => (type === 'wiki' ? 'Wiki' : type === 'html' ? 'HTML' : 'MD'))
              .join('/') +
              ' ×' +
              e.weight,
      ),
    );
    area.append(b);
  }
  const issues = catalog.refs
    .get(id)!
    .flatMap((r, i) => (r.issue ? [r.issue + ' · ' + doc.links[i]!.target] : []));
  if (issues.length)
    area.append(
      el('h3', t('Link diagnostics', '链接诊断')),
      el('p', issues.slice(0, 100).join('\n')),
    );
  if (doc.metadata.length)
    area.append(el('h3', t('Properties', '属性')), el('p', doc.metadata.join('\n')));
  if (doc.headings.length) area.append(el('h3', t('Outline', '章节')));
  for (const h of doc.headings.slice(0, 100))
    area.append(
      button(
        h.title,
        () => {
          openReader = true;
          raw = false;
          inspect(h.anchor);
        },
        'book',
      ),
    );
}
let results: string[] = [];
let lastVisible: typeof c.visible.ids | undefined;
function list() {
  const files = $('files');
  files.replaceChildren();
  if (lastVisible !== c.visible.ids) {
    lastVisible = c.visible.ids;
    results = c.visible.scores
      .filter((s) => c.visible.ids.has(s.id))
      .sort(
        (a, b) =>
          b.total - a.total ||
          catalog.docs.get(a.id)!.path.localeCompare(catalog.docs.get(b.id)!.path),
      )
      .map((s) => s.id);
  }
  if (page * 200 >= results.length) page = 0;
  if (!results.length) {
    files.append(el('p', t('No documents in view', '当前视图没有文档')));
    return;
  }
  const rank = new Map(c.visible.emptyQuery ? [] : c.visible.scores.map((s) => [s.id, s.total]));
  let previous: string | undefined;
  const frag = document.createDocumentFragment();
  for (const id of results.slice(200 * page, 200 * (page + 1))) {
    const doc = catalog.docs.get(id)!;
    const folder = doc.path.split('/').slice(0, -1).join('/');
    if (c.visible.emptyQuery && folder !== previous) {
      if (folder) {
        const title = el('div', folder, 'group');
        title.prepend(svg('folder'));
        frag.append(title);
      }
      previous = folder;
    }
    const b = button(
      doc.title,
      (event) => pick(id, event.ctrlKey || event.metaKey),
      'note',
      false,
      'file',
    );
    b.dataset.id = id;
    b.title = doc.path;
    b.setAttribute('aria-pressed', String(c.selected.has(id)));
    b.style.setProperty('--ink', c.colors.get(id) ?? 'var(--accent)');
    if (!c.visible.emptyQuery)
      b.append(el('small', doc.path + ' · ' + Math.round((rank.get(id) ?? 0) * 100) + '%'));
    frag.append(b);
  }
  if (page)
    frag.append(
      button(
        t('Previous', '上一页'),
        () => {
          page--;
          list();
        },
        'back',
      ),
    );
  if ((page + 1) * 200 < results.length)
    frag.append(
      button(
        t('Next', '下一页'),
        () => {
          page++;
          list();
        },
        'arrow',
      ),
    );
  files.append(frag);
  files.scrollTop = 0;
}
function refresh() {
  panels();
  list();
  inspect();
  renderer?.update();
  $('counts').textContent =
    results.length +
    ' / ' +
    catalog.docs.size +
    t(' documents', ' 篇文档') +
    '  ·  ' +
    c.visible.edges.length +
    t(' links', ' 条链接');
  range.disabled = c.visible.emptyQuery;
  range.value = String(c.filter.threshold);
  percent.value = range.value + '%';
  const empty = $('empty');
  empty.hidden = !!results.length;
  $('modebar').hidden = $('camera').hidden = !catalog.docs.size;
  empty.replaceChildren();
  if (!results.length) {
    if (!w.sources.length) {
      const mark = el('img');
      mark.src = './mark.svg';
      mark.width = 52;
      mark.alt = '';
      empty.append(
        mark,
        el('h1', t('Map your Markdown', '探索 Markdown 图谱')),
        el(
          'p',
          t(
            'Drop files, a folder or a ZIP here. Everything stays on this device.',
            '拖放文件、文件夹或 ZIP。文档仅保存在本设备。',
          ),
        ),
        button(t('Import documents', '导入文档'), importDialog, 'add', false, 'primary'),
        button(t('Explore sample', '浏览示例'), openSample, 'frontier'),
      );
    } else
      empty.append(
        el('h2', t('No visible documents', '没有可见文档')),
        button(
          catalog.docs.size ? t('Clear search', '清除搜索') : t('Edit exclusions', '更改排除范围'),
          () => {
            if (!catalog.docs.size) settingsDialog();
            else {
              query.value = '';
              filter();
            }
          },
          'refresh',
        ),
      );
  }
}
function render() {
  clearTimeout(queryTimer);
  query.value = c.filter.query;
  header();
  panels();
  refresh();
  mount();
  saved();
}
function filter() {
  clearTimeout(queryTimer);
  try {
    c.setFilter(query.value, Number(range.value));
    page = 0;
    notice('');
    refresh();
    schedule();
    return true;
  } catch (error) {
    notice(error, true);
    return false;
  }
}
query.oninput = range.oninput = () => {
  percent.value = range.value + '%';
  clearTimeout(queryTimer);
  queryTimer = window.setTimeout(filter, 100);
};
query.onkeydown = (event) => {
  if (event.key === 'Enter' && filter() && results[0]) pick(results[0]);
};
query.parentElement!.prepend(svg('search'));
for (const name of ['documents', 'folder', 'backup']) {
  const field = $<HTMLInputElement>(name);
  field.onchange = () => {
    if (!field.files?.length) return;
    if (name === 'backup') {
      const backup = field.files[0]!;
      guard(save().then(() => index({ workspace: w, backup })));
    } else void update(selected(field.files));
    field.value = '';
  };
}
window.ondragover = (e) => {
  e.preventDefault();
  document.body.classList.add('drag');
};
window.ondragleave = () => document.body.classList.remove('drag');
window.ondrop = (e) => {
  e.preventDefault();
  document.body.classList.remove('drag');
  if (e.dataTransfer) void update(undefined, e.dataTransfer);
};
document.addEventListener('keydown', (e) => {
  if (popup.open || busy) return;
  const key = e.key.toLowerCase(),
    ctrl = e.ctrlKey || e.metaKey;
  if (ctrl && key === 's') {
    e.preventDefault();
    void save();
  } else if (ctrl && key === 'k') {
    e.preventDefault();
    commands();
  } else if (key === '/' && e.target !== query) {
    e.preventDefault();
    query.focus();
  } else if (key === 'escape') {
    if (openReader) openReader = false;
    else showInspector = false;
    panels();
    inspect();
  }
});
const grip = $('grip');
function resize(width: number) {
  document.body.style.setProperty(
    '--inspector',
    Math.max(268, Math.min(width, innerWidth * 0.55)) + 'px',
  );
}
grip.onpointerdown = (e) => grip.setPointerCapture(e.pointerId);
grip.onpointermove = (e) => {
  if (grip.hasPointerCapture(e.pointerId)) resize(innerWidth - e.clientX);
};
grip.onkeydown = (e) => {
  if (['ArrowLeft', 'ArrowRight'].includes(e.key))
    resize($('inspector').offsetWidth + (e.key === 'ArrowLeft' ? 16 : -16));
};
narrow.onchange = () => {
  showFiles = !narrow.matches;
  panels();
};
matchMedia('(prefers-color-scheme: dark)').onchange = () => renderer?.update();
for (const name of ['pointerup', 'wheel', 'keydown']) $('surface').addEventListener(name, schedule);
document.onvisibilitychange = () => {
  if (document.hidden && saveTimer) void save();
};
window.addEventListener('pagehide', (e) => {
  if (!e.persisted) {
    discardWorker();
    renderer?.dispose();
    endPreview?.();
    channel?.close();
  }
});
channel?.addEventListener('message', (e) => {
  if (e.data === w.id) {
    clearTimeout(saveTimer);
    saveTimer = 0;
    location.replace(location.pathname);
  }
});
async function start() {
  render();
  try {
    store = await LocalStore.open();
    saved();
    const [target, id] = location.hash.slice(1).split('/');
    const active = target || (await store.active());
    if (active) {
      await switchTo(active);
      if (id && catalog.docs.has(id)) pick(id);
    }
  } catch (error) {
    notice(error, true);
    saved();
  }
  if (location.protocol !== 'chrome-extension:' && 'serviceWorker' in navigator)
    void navigator.serviceWorker
      .register('./offline.js')
      .catch(() => notice(t('Offline cache unavailable', '无法启用离线缓存')));
}
void start();
