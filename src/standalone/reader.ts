import type { Document, Resolution } from '../documents/model';
import type { Piece } from '../documents/markdown';
// Only emit literal element names and text. Neither URLs nor HTML are assigned to the DOM.
export function preview(
  container: HTMLElement,
  doc: Document,
  refs: Resolution[],
  jump: (target: Resolution) => void,
  anchor?: string,
) {
  const worker = new Worker('./indexer.js');
  worker.onerror = () => {
    container.textContent = doc.text;
    worker.terminate();
  };
  worker.onmessage = (event: MessageEvent<{ pieces?: Piece[] }>) => {
    worker.terminate();
    if (!event.data.pieces) {
      container.textContent = doc.text;
      return;
    }
    let current = container,
      index = 0;
    const allowed = new Set([
      'h1',
      'h2',
      'h3',
      'h4',
      'h5',
      'h6',
      'p',
      'em',
      'strong',
      's',
      'ol',
      'ul',
      'li',
      'table',
      'thead',
      'tbody',
      'tr',
      'th',
      'td',
      'pre',
      'code',
      'blockquote',
      'br',
      'hr',
    ]);
    for (const part of event.data.pieces) {
      if (part.close) {
        if (allowed.has(part.tag) || part.tag === 'a')
          current = current === container ? container : (current.parentElement ?? container);
        continue;
      }
      if (part.tag === 'text') {
        current.append(document.createTextNode(part.text ?? ''));
        continue;
      }
      if (part.tag === 'a') {
        const target = part.ref?.target;
        const local = target && !/^(?:[a-z][\w+.-]*:|\/\/)/i.test(target) ? refs[index++] : null;
        const node = document.createElement(local?.id ? 'button' : 'span');
        if (local?.id) {
          node.className = 'inline';
          node.onclick = () => jump(local);
        }
        current.append(node);
        current = node;
        continue;
      }
      if (!allowed.has(part.tag)) continue;
      const child = document.createElement(part.tag);
      if (part.anchor) child.dataset.anchor = part.anchor;
      current.append(child);
      if (part.text !== undefined) child.textContent = part.text;
      else if (part.tag !== 'hr' && part.tag !== 'br') current = child;
    }
    if (anchor)
      Array.from(container.querySelectorAll<HTMLElement>('[data-anchor]'))
        .find((item) => item.dataset.anchor === anchor)
        ?.scrollIntoView({ block: 'start' });
  };
  worker.postMessage({ preview: doc.text, path: doc.path });
  return () => worker.terminate();
}
