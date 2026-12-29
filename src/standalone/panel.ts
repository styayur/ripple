import { LocalStore } from './storage';
import { normalizeText } from '../core/query-parser';
declare const chrome: { runtime: { sendMessage(message: string): Promise<boolean> } };
const field = document.querySelector('input')!;
const open = document.querySelector('button')!;
const list = document.getElementById('matches')!;
open.onclick = () => {
  void chrome.runtime.sendMessage('open-workspace');
};
async function refresh() {
  const store = await LocalStore.open();
  async function update() {
    const id = await store.active();
    const w = id ? await store.load(id) : undefined;
    const zh = w?.settings.lang === 'zh';
    open.textContent = zh ? '打开工作台' : 'Open workspace';
    document.documentElement.lang = zh ? 'zh-CN' : 'en';
    field.placeholder = zh ? '按路径搜索' : 'Find by path';
    field.setAttribute('aria-label', field.placeholder);
    field.oninput = () => {
      list.replaceChildren();
      if (!w) return;
      const q = normalizeText(field.value);
      for (const file of w.sources) {
        if (
          !normalizeText(file.path).includes(q) ||
          w.settings.exclude.some((p) => file.path === p || file.path.startsWith(p + '/'))
        )
          continue;
        const link = document.createElement('a');
        link.textContent = file.path;
        link.href = './index.html#' + w.id + '/' + file.id;
        link.target = '_blank';
        link.rel = 'noopener';
        list.append(link);
        if (list.childElementCount >= 100) break;
      }
    };
    field.dispatchEvent(new Event('input'));
  }
  await update();
  window.addEventListener('focus', () => {
    void update();
  });
  new BroadcastChannel('ripple-refresh').onmessage = () => {
    void update();
  };
}
void refresh().catch((error) => {
  list.textContent = String(error);
});
