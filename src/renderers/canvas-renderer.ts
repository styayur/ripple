import type { GraphRenderer, RendererEvents } from './renderer-interface';
import type { WorkspaceController } from '../workspace/workspace-controller';
import type { Position, ViewMode, ViewState, VisibleGraph } from '../core/graph-model';
import { camera2D } from '../core/graph-model';
import { convexHull, hashId } from '../core/graph-algorithms';
import workerSource from './layout.worker.ts?worker';

import { Overview } from './overview';
type ScreenPoint = { id: string; position: Position; x: number; y: number; radius: number };
type CanvasMode = Exclude<ViewMode, 'galaxy'>;
export class CanvasGraphRenderer implements GraphRenderer {
  private canvas!: HTMLCanvasElement;
  private context!: CanvasRenderingContext2D;
  private resize: ResizeObserver | undefined;
  private worker: Worker | undefined;
  private workerUrl = '';
  private workerRevision = -1;
  private workerIds: readonly string[] = [];
  private width = 1;
  private height = 1;
  private frame = 0;
  private autoFit = false;
  private hover: string | undefined;
  private projected = new Map<string, ScreenPoint>();
  private points: ScreenPoint[] = [];
  private onScreen: ScreenPoint[] = [];
  private projectionRevision = -1;
  private cellsDirty = true;
  private visibility: ReadonlySet<string> | undefined;
  private readonly palette = new Map<string, string>();
  private sample: CanvasRenderingContext2D | undefined;
  private overview: Overview | undefined;
  private ink = new Map<string, number>();
  private cells = new Map<number, Pick<ScreenPoint, 'id' | 'x' | 'y'>[]>();
  private gridFrame:
    { ids: ReadonlySet<string>; xy: Float64Array; positions: Position[] } | undefined;
  private linkedEdges: VisibleGraph['edges'] | undefined;
  private endpoints: (ScreenPoint | undefined)[] = [];
  private readonly obstacles: DOMRect[] = [];
  private disposed = false;
  private pointer:
    { id: number; x: number; y: number; moved: boolean; node: string | undefined } | undefined;
  private readonly cleanup: (() => void)[] = [];
  private readonly state: ViewState;
  private hullRevision = -1;
  private hullVisibility: ReadonlySet<string> | undefined;
  private hulls: { key: string; points: readonly { x: number; y: number }[] }[] = [];
  private accent = '#608ba8';
  private text = '#bbc7d4';
  private background = '#20252b';
  private edge = '#647385';
  constructor(
    readonly mode: CanvasMode,
    private readonly controller: WorkspaceController,
    private readonly events: RendererEvents,
  ) {
    this.state = controller.views.get(mode)!;
  }
  mount(container: HTMLElement): void {
    this.canvas = container.ownerDocument.createElement('canvas');
    this.canvas.className = 'ripple-canvas';
    this.canvas.tabIndex = 0;
    this.canvas.setAttribute('role', 'img');
    this.canvas.setAttribute(
      'aria-label',
      this.events.label ??
        `${this.mode} graph. Drag to pan, wheel to zoom. Frontier nodes can be dragged and pinned. Use toolbar or node list for keyboard navigation.`,
    );
    container.append(this.canvas);
    // Prefer a CPU backing store for large batches. This avoids a long upload
    // queue before creating a new 3D context on software-rendered Chromium.
    const context = this.canvas.getContext('2d', {
      willReadFrequently: this.controller.snapshot.nodes.length >= 1000,
    });
    if (!context) throw new Error('Canvas 2D is unavailable.');
    this.context = context;
    this.listen(
      'wheel',
      (event: WheelEvent) => {
        event.preventDefault();
        this.zoomAt(Math.exp(-event.deltaY * 0.001), event.offsetX, event.offsetY);
      },
      { passive: false },
    );
    this.listen('pointerdown', (event: PointerEvent) => {
      this.autoFit = false;
      if (event.button !== 0) return;
      this.canvas.focus();
      this.canvas.setPointerCapture(event.pointerId);
      this.pointer = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        moved: false,
        node: this.hit(event.offsetX, event.offsetY),
      };
    });
    this.listen('pointermove', (event: PointerEvent) => {
      if (!this.pointer) {
        const id = this.hit(event.offsetX, event.offsetY);
        if (id !== this.hover) {
          this.hover = id;
          this.canvas.style.cursor = id ? 'pointer' : 'grab';
          this.drawSoon();
        }
        return;
      }
      const dx = event.clientX - this.pointer.x;
      const dy = event.clientY - this.pointer.y;
      if (Math.abs(dx) + Math.abs(dy) > 2) this.pointer.moved = true;
      this.pointer.x = event.clientX;
      this.pointer.y = event.clientY;
      if (this.mode === 'frontier' && this.pointer.node) {
        const position = this.state.positions.get(this.pointer.node)!;
        position.x += dx / this.state.camera.zoom;
        position.y += dy / this.state.camera.zoom;
        position.pinned = true;
        this.worker?.postMessage({ type: 'pin', id: this.pointer.node, ...position });
      } else {
        this.state.camera.x -= dx / this.state.camera.zoom;
        this.state.camera.y -= dy / this.state.camera.zoom;
      }
      this.drawSoon();
    });
    this.listen('pointerup', (event: PointerEvent) => {
      const pointer = this.pointer;
      this.pointer = undefined;
      if (this.canvas.hasPointerCapture(event.pointerId))
        this.canvas.releasePointerCapture(event.pointerId);
      if (pointer && !pointer.moved && pointer.node) {
        this.events.pick(pointer.node, event.ctrlKey || event.metaKey);
        if (!event.ctrlKey && !event.metaKey && !event.altKey) this.events.open(pointer.node);
      }
      this.drawSoon();
    });
    this.listen('pointercancel', () => {
      this.pointer = undefined;
    });
    this.listen('pointerleave', () => {
      this.hover = undefined;
      this.drawSoon();
    });
    this.listen('keydown', (event: KeyboardEvent) => {
      this.autoFit = false;
      if (['+', '=', '-'].includes(event.key)) {
        this.zoom(event.key === '-' ? 0.8 : 1.25);
        event.preventDefault();
      }
      if (event.key === '0') {
        this.fit();
        event.preventDefault();
      }
      const offsets: Record<string, [number, number]> = {
        ArrowLeft: [-50, 0],
        ArrowRight: [50, 0],
        ArrowUp: [0, -50],
        ArrowDown: [0, 50],
      };
      const move = offsets[event.key];
      if (move) {
        this.state.camera.x += move[0] / this.state.camera.zoom;
        this.state.camera.y += move[1] / this.state.camera.zoom;
        this.drawSoon();
        event.preventDefault();
      }
    });
    this.resize = new ResizeObserver(() => this.measure());
    this.resize.observe(container);
    this.measure();
    this.update();
  }
  private listen<K extends keyof HTMLElementEventMap>(
    name: K,
    callback: (event: HTMLElementEventMap[K]) => void,
    options?: AddEventListenerOptions,
  ): void {
    this.canvas.addEventListener(name, callback, options);
    this.cleanup.push(() => this.canvas.removeEventListener(name, callback, options));
  }
  private measure(): void {
    const priorWidth = this.width;
    const box = this.canvas.parentElement!.getBoundingClientRect();
    this.width = Math.max(1, box.width);
    this.height = Math.max(1, box.height);
    const dpr = Math.min(2, this.canvas.ownerDocument.defaultView?.devicePixelRatio ?? 1);
    if (
      this.canvas.width === Math.round(this.width * dpr) &&
      this.canvas.height === Math.round(this.height * dpr) &&
      priorWidth === this.width
    )
      return;
    this.canvas.width = Math.round(this.width * dpr);
    this.canvas.height = Math.round(this.height * dpr);
    this.context.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (priorWidth > 1 && this.width < priorWidth * 0.65 && this.events.layoutWorker) this.fit();
    this.obstacles.length = 0;
    this.canvas
      .parentElement!.parentElement?.querySelectorAll('#modebar,#camera')
      .forEach((item) => {
        const r = item.getBoundingClientRect();
        this.obstacles.push(
          new DOMRect(r.x - box.x - 4, r.y - box.y - 4, r.width + 8, r.height + 8),
        );
      });
    this.drawSoon();
  }
  update(): void {
    if (this.disposed) return;
    const colors = getComputedStyle(this.canvas);
    this.accent = colors.getPropertyValue('--interactive-accent').trim() || '#608ba8';
    this.text = colors.getPropertyValue('--text-normal').trim() || '#bbc7d4';
    this.background = colors.getPropertyValue('--background-primary').trim() || '#20252b';
    this.edge = colors.getPropertyValue('--text-faint').trim() || '#647385';
    this.canvas.dataset.mode = this.mode;
    this.canvas.dataset.visibleCount = String(this.controller.visible.ids.size);
    if (
      this.mode === 'cluster' &&
      (this.hullRevision !== this.controller.layoutRevision ||
        this.hullVisibility !== this.controller.visible.ids)
    ) {
      this.hullRevision = this.controller.layoutRevision;
      this.hullVisibility = this.controller.visible.ids;
      this.hulls = [];
      for (const [key, ids] of this.controller.analysis.groups) {
        if (this.hulls.length === 200) break;
        const members: Position[] = [];
        for (const id of ids) {
          if (!this.controller.visible.ids.has(id)) continue;
          const position = this.state.positions.get(id);
          if (position) members.push(position);
        }
        this.hulls.push({ key, points: convexHull(members) });
      }
    }
    if (this.controller.snapshot.nodes.length && !this.state.initialized) {
      this.state.initialized = true;
      this.autoFit = this.mode === 'frontier' && !!this.events.layoutWorker;
      this.fit();
    }
    if (this.mode === 'frontier' && this.workerRevision !== this.controller.layoutRevision)
      this.startPhysics();
    this.drawSoon();
  }
  private startPhysics(): void {
    this.stopWorker();
    this.workerRevision = this.controller.layoutRevision;
    if (!this.controller.snapshot.nodes.length || !this.state.physics) return;
    try {
      if (this.events.layoutWorker) this.worker = this.events.layoutWorker();
      else {
        this.workerUrl = URL.createObjectURL(new Blob([workerSource], { type: 'text/javascript' }));
        this.worker = new Worker(this.workerUrl);
      }
      this.workerIds = this.controller.snapshot.nodes.map((node) => node.id);
      this.worker.onmessage = (event: MessageEvent<{ positions: Float32Array; done: boolean }>) => {
        if (this.disposed || event.target !== this.worker) return;
        const positions = event.data.positions;
        for (let i = 0; i < this.workerIds.length; i++) {
          const point = this.state.positions.get(this.workerIds[i]!);
          if (point && !point.pinned) {
            point.x = positions[i * 2]!;
            point.y = positions[i * 2 + 1]!;
          }
        }
        if (this.autoFit && event.data.done) {
          this.fit();
          this.autoFit = false;
        }
        this.drawSoon();
      };
      this.worker.onerror = () => {
        this.stopWorker();
        this.events.notice(
          'Force worker failed. Existing positions and navigation remain available; reopen Frontier to retry.',
        );
      };
      const coordinates = new Float64Array(this.workerIds.length * 3);
      const indices = new Map<string, number>();
      this.workerIds.forEach((id, i) => {
        indices.set(id, i);
        const p = this.state.positions.get(id)!;
        coordinates[3 * i] = p.x;
        coordinates[3 * i + 1] = p.y;
        coordinates[3 * i + 2] = Number(p.pinned);
      });
      const links = new Uint32Array(2 * this.controller.snapshot.edges.length);
      this.controller.snapshot.edges.forEach(({ source, target }, i) => {
        links[2 * i] = indices.get(source)!;
        links[2 * i + 1] = indices.get(target)!;
      });
      this.worker.postMessage({ type: 'start', ids: this.workerIds, coordinates, links }, [
        coordinates.buffer,
        links.buffer,
      ]);
    } catch {
      this.stopWorker();
      this.events.notice(
        'Force worker unavailable. Existing layout is retained; node dragging and camera controls still work.',
      );
    }
  }
  private stopWorker(): void {
    this.worker?.terminate();
    this.worker = undefined;
    if (this.workerUrl) URL.revokeObjectURL(this.workerUrl);
    this.workerUrl = '';
  }
  private project(position: Position): { x: number; y: number } {
    return {
      x: (position.x - this.state.camera.x) * this.state.camera.zoom + this.width / 2,
      y: (position.y - this.state.camera.y) * this.state.camera.zoom + this.height / 2,
    };
  }
  private hit(x: number, y: number): string | undefined {
    // Camera changes during a drag never query the picker. Rebuild once per
    // presented projection, only if a pointer actually needs it.
    if (this.cellsDirty) {
      this.cells.clear();
      const insert = (p: Pick<ScreenPoint, 'id' | 'x' | 'y'>) => {
        const cell = Math.floor(p.x / 24) + 65536 * Math.floor(p.y / 24);
        const bucket = this.cells.get(cell);
        if (bucket) bucket.push(p);
        else this.cells.set(cell, [p]);
      };
      if (this.gridFrame) {
        const { ids, xy } = this.gridFrame;
        let i = 0;
        for (const id of ids) {
          const x = xy[i++]!,
            y = xy[i++]!;
          if (!Number.isNaN(x)) insert({ id, x, y });
        }
      } else for (const p of this.onScreen) insert(p);
      this.cellsDirty = false;
    }
    let found: string | undefined;
    let distance = 144;
    const center = Math.floor(x / 24) + 65536 * Math.floor(y / 24);
    for (let row = -1; row <= 1; row++)
      for (let col = -1; col <= 1; col++) {
        const bucket = this.cells.get(center + row * 65536 + col);
        if (!bucket) continue;
        for (const p of bucket) {
          // Use the presented projection, even if the next layout tick has arrived.
          const d = (p.x - x) ** 2 + (p.y - y) ** 2;
          if (d < distance) {
            found = p.id;
            distance = d;
          }
        }
      }
    return found;
  }
  private drawSoon(): void {
    if (!this.frame && !this.disposed)
      this.frame = requestAnimationFrame(() => {
        this.frame = 0;
        this.draw();
      });
  }
  private draw(): void {
    if (this.disposed) return;
    const started = performance.now();
    const ctx = this.context;
    ctx.fillStyle = this.background;
    ctx.fillRect(0, 0, this.width, this.height);
    const visible = this.controller.visible;
    const camera = this.state.camera;
    let overview: Overview | undefined;
    if (
      visible.ids.size >= 10000 &&
      camera.zoom < 0.5 &&
      this.canvas.width * this.canvas.height <= 4000000 &&
      this.canvas.width &&
      this.canvas.height
    ) {
      if (!this.sample) {
        const swatch = this.canvas.ownerDocument.createElement('canvas');
        swatch.width = swatch.height = 1;
        this.sample = swatch.getContext('2d', { willReadFrequently: true }) ?? undefined;
      }
      if (this.sample) {
        if (!this.overview?.reset()) this.overview = new Overview(ctx, this.ink, this.sample);
        overview = this.overview;
      }
    }
    if (
      overview &&
      this.mode === 'dense' &&
      camera.zoom < 0.3 &&
      !this.controller.colors.size &&
      !this.hover &&
      !this.controller.selected.size &&
      !this.controller.route.size
    ) {
      if (
        this.gridFrame?.ids !== visible.ids ||
        this.projectionRevision !== this.controller.layoutRevision
      ) {
        this.projectionRevision = this.controller.layoutRevision;
        this.linkedEdges = undefined;
        this.endpoints.length = 0;
        this.projected.clear();
        this.points.length = this.onScreen.length = 0;
        this.visibility = undefined;
        this.cells.clear();
        const positions: Position[] = [];
        for (const id of visible.ids) positions.push(this.state.positions.get(id)!);
        this.gridFrame = {
          ids: visible.ids,
          xy: new Float64Array(2 * visible.ids.size),
          positions,
        };
      }
      const { xy, positions } = this.gridFrame;
      let i = 0;
      for (const pos of positions) {
        const x = (pos.x - camera.x) * camera.zoom + this.width / 2;
        const y = (pos.y - camera.y) * camera.zoom + this.height / 2;
        xy[i++] = this.inside(x, y) ? x : NaN;
        xy[i++] = y;
      }
      this.cellsDirty = true;
      const count = overview.squares(xy, this.accent);
      overview.finish();
      this.recordDraw(started, count, 0);
      return;
    }
    this.gridFrame = undefined;
    const projected = this.projected;
    if (
      this.visibility !== visible.ids ||
      this.projectionRevision !== this.controller.layoutRevision
    ) {
      this.projectionRevision = this.controller.layoutRevision;
      projected.clear();
      this.linkedEdges = undefined;
      this.cells.clear();
      this.points.length = 0;
      this.visibility = visible.ids;
      for (const id of visible.ids) {
        const position = this.state.positions.get(id);
        if (!position) continue;
        const radius =
          this.mode === 'dense'
            ? 2
            : Math.max(
                3,
                Math.min(
                  10,
                  (visible.ids.size < 100 ? 4 : 3) +
                    Math.log1p(this.controller.analysis.adjacency.get(id)?.size ?? 0) * 1.55,
                ),
              );
        const p = { id, position, x: 0, y: 0, radius };
        this.points.push(p);
      }
    }
    // At overview scale Dense paints every visible point with no edges or labels.
    // Build the ID lookup on the first frame that needs one, including a pick.
    if (
      !projected.size &&
      (this.mode !== 'dense' ||
        camera.zoom >= 0.3 ||
        visible.ids.size < 80 ||
        this.hover ||
        this.controller.selected.size ||
        this.controller.route.size)
    ) {
      for (const p of this.points) projected.set(p.id, p);
    }
    this.cellsDirty = true;
    this.onScreen.length = 0;
    for (const p of this.points) {
      p.x = (p.position.x - camera.x) * camera.zoom + this.width / 2;
      p.y = (p.position.y - camera.y) * camera.zoom + this.height / 2;
      if (this.inViewport(p)) this.onScreen.push(p);
    }
    const colors = this.controller.colors;
    const selected = this.controller.selected;
    const route = this.controller.route;
    const neighbors = new Set<string>();
    const active = (id: string) => selected.has(id) || id === this.hover;
    if (this.mode === 'cluster') this.drawHulls();
    const edgeLimit = this.mode === 'dense' && camera.zoom < 0.3 ? 0 : 30_000;
    let edgeCount = 0;
    ctx.globalAlpha = visible.ids.size < 100 ? 0.46 : 0.35;
    ctx.lineWidth = visible.ids.size < 100 ? 1 : 0.7;
    ctx.strokeStyle = this.edge;
    ctx.beginPath();
    // Keep a bounded prefix of endpoint references across pans and physics
    // ticks. Their screen coordinates are updated before every stroke.
    if (this.linkedEdges !== visible.edges) {
      this.linkedEdges = visible.edges;
      this.endpoints.length = 0;
    }
    const endpoints = this.endpoints;
    for (let i = 0; i < visible.edges.length && edgeCount < edgeLimit; i++) {
      const j = i * 2;
      let a: ScreenPoint | undefined, b: ScreenPoint | undefined;
      if (j < endpoints.length) {
        a = endpoints[j];
        b = endpoints[j + 1];
      } else {
        const edge = visible.edges[i]!;
        a = projected.get(edge.source);
        b = projected.get(edge.target);
        if (i < edgeLimit) endpoints.push(a, b);
      }
      if (!a || !b) continue;
      if (
        (a.x < 0 && b.x < 0) ||
        (a.x > this.width && b.x > this.width) ||
        (a.y < 0 && b.y < 0) ||
        (a.y > this.height && b.y > this.height)
      )
        continue;
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      edgeCount++;
    }
    ctx.stroke();
    if (this.mode === 'cluster') {
      ctx.strokeStyle = this.accent;
      ctx.globalAlpha = 0.8;
      // At overview zoom, draw continuous strokes for every eligible bridge.
      if (camera.zoom >= 0.3) ctx.setLineDash([4, 4]);
      ctx.beginPath();
      let drawn = 0;
      for (const edge of this.controller.analysis.bridges) {
        if (drawn >= 10_000) break;
        if (!this.controller.accepts(edge)) continue;
        const a = projected.get(edge.source),
          b = projected.get(edge.target);
        if (
          a &&
          b &&
          !(
            Math.max(a.x, b.x) < 0 ||
            Math.min(a.x, b.x) > this.width ||
            Math.max(a.y, b.y) < 0 ||
            Math.min(a.y, b.y) > this.height
          )
        ) {
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          drawn++;
        }
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if ((this.hover || selected.size) && edgeLimit) {
      ctx.strokeStyle = this.accent;
      ctx.lineWidth = 1.8;
      ctx.globalAlpha = 0.9;
      ctx.beginPath();
      let budget = 30000;
      const candidates =
        this.hover && !selected.size
          ? this.controller.connections(this.hover)
          : selected.size === 1 && !this.hover
            ? this.controller.connections(selected.values().next().value!)
            : visible.edges;
      for (const edge of candidates) {
        if (!active(edge.source) && !active(edge.target)) continue;
        if (--budget < 0) break;
        neighbors.add(edge.source);
        neighbors.add(edge.target);
        const a = projected.get(edge.source)!,
          b = projected.get(edge.target)!;
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        const angle = Math.atan2(b.y - a.y, b.x - a.x);
        if (!edge.inference && visible.ids.size < 500)
          for (const delta of [-0.4, 0.4]) {
            ctx.moveTo(b.x - 9 * Math.cos(angle), b.y - 9 * Math.sin(angle));
            ctx.lineTo(b.x - 15 * Math.cos(angle + delta), b.y - 15 * Math.sin(angle + delta));
          }
      }
      ctx.stroke();
    }
    if (route.size) {
      ctx.beginPath();
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#e48d31';
      ctx.globalAlpha = 1;
      for (const id of route) {
        const p = projected.get(id)!;
        ctx.lineTo(p.x, p.y);
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    let drawn = 0;
    const pins: { x: number; y: number; radius: number }[] = [];
    if (this.mode === 'dense') {
      let previous = '';
      for (const point of this.onScreen) {
        const id = point.id;
        const color = colors.get(id) ?? this.accent;
        if (overview) {
          overview.paint(point.x, point.y, 2, color, true);
          drawn++;
          continue;
        }
        if (previous !== color) {
          ctx.fillStyle = color;
          previous = color;
        }
        ctx.fillRect(Math.round(point.x) - 2, Math.round(point.y) - 2, 4, 4);
        drawn++;
      }
    } else {
      for (const point of this.onScreen) {
        const id = point.id;
        const style =
          colors.get(id) ??
          (this.mode === 'cluster'
            ? this.groupColor(this.controller.analysis.communities.get(id) ?? id)
            : this.accent);
        const radius = point.radius;
        if (overview) {
          overview.paint(point.x, point.y, radius, style, false);
          if (point.position.pinned) pins.push(point);
          drawn++;
          continue;
        }
        ctx.fillStyle = style;
        ctx.beginPath();
        ctx.arc(point.x, point.y, radius, 0, Math.PI * 2);
        ctx.fill();
        if (visible.ids.size < 500) {
          ctx.strokeStyle = this.background;
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
        if (point.position.pinned) {
          ctx.strokeStyle = this.text;
          ctx.beginPath();
          ctx.arc(point.x, point.y, radius + 3, 0, Math.PI * 2);
          ctx.stroke();
        }
        drawn++;
      }
    }
    overview?.finish();
    ctx.strokeStyle = this.text;
    ctx.lineWidth = 2;
    for (const p of pins) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius + 3, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (this.hover) neighbors.add(this.hover);
    for (const id of neighbors) {
      const p = projected.get(id);
      if (!p) continue;
      ctx.strokeStyle = colors.get(id) ?? this.accent;
      ctx.lineWidth = active(id) ? 3 : 1;
      ctx.beginPath();
      ctx.arc(p.x, p.y, active(id) ? 12 : 9, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.lineWidth = 2;
    ctx.strokeStyle = this.text;
    for (const id of this.controller.selected) {
      const point = projected.get(id);
      if (point) {
        ctx.beginPath();
        ctx.arc(point.x, point.y, 13, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    if (camera.zoom > (this.mode === 'dense' ? 1.5 : 0.65) || visible.ids.size < 80) {
      let labels = 0;
      ctx.font = '500 13px "Segoe UI", sans-serif';
      ctx.fillStyle = this.text;
      const occupied: { x: number; y: number; width: number; height: number }[] = [
        ...this.obstacles,
      ];
      if (visible.ids.size < 150)
        for (const p of projected.values())
          occupied.push({ x: p.x - 9, y: p.y - 9, width: 18, height: 18 });
      for (const priority of [true, false])
        for (const node of this.controller.snapshot.nodes) {
          if (active(node.id) !== priority) continue;
          if (labels >= 120) break;
          const point = projected.get(node.id);
          if (!point || !this.inViewport(point)) continue;
          const title = node.title.slice(0, 48);
          const width = ctx.measureText(title).width + 6;
          const candidates = [
            { x: point.x + 10, y: point.y - 20 },
            { x: point.x - width - 10, y: point.y - 20 },
            { x: point.x + 10, y: point.y + 8 },
            { x: point.x - width - 10, y: point.y + 8 },
          ];
          const place = candidates.find(
            (p) =>
              p.x >= 0 &&
              p.y >= 0 &&
              p.x + width <= this.width &&
              p.y + 15 <= this.height &&
              !occupied.some(
                (box) =>
                  p.x < box.x + box.width &&
                  p.x + width > box.x &&
                  p.y < box.y + box.height &&
                  p.y + 15 > box.y,
              ),
          );
          if (!place) continue;
          ctx.lineWidth = 4;
          ctx.lineJoin = 'round';
          ctx.strokeStyle = this.background;
          ctx.strokeText(title, place.x + 3, place.y + 12);
          ctx.fillText(title, place.x + 3, place.y + 12);
          occupied.push({ ...place, width, height: 15 });
          labels++;
        }
    }
    this.recordDraw(started, drawn, edgeCount);
  }
  private recordDraw(started: number, drawn: number, edgeCount: number) {
    this.canvas.dataset.drawMs = (performance.now() - started).toFixed(2);
    this.canvas.dataset.firstDrawMs ??= this.canvas.dataset.drawMs;
    this.canvas.dataset.drawnNodes = String(drawn);
    this.canvas.dataset.drawnEdges = String(edgeCount);
  }
  private inViewport(point: { x: number; y: number }): boolean {
    return this.inside(point.x, point.y);
  }
  private inside(x: number, y: number) {
    return x >= -15 && x <= this.width + 15 && y >= -15 && y <= this.height + 15;
  }
  private groupColor(id: string): string {
    let value = this.palette.get(id);
    if (!value) {
      value = 'hsl(' + (hashId(id) % 360) + ' 48% 58%)';
      this.palette.set(id, value);
    }
    return value;
  }
  private drawHulls(): void {
    const ctx = this.context;
    for (const { key, points } of this.hulls) {
      const hull = points.map((point) => this.project({ ...point, z: 0, pinned: false }));
      if (hull.length < 2) continue;
      ctx.strokeStyle = this.groupColor(key);
      ctx.fillStyle = this.groupColor(key);
      ctx.lineWidth = 20;
      ctx.lineJoin = 'round';
      ctx.globalAlpha = 0.12;
      ctx.beginPath();
      ctx.moveTo(hull[0]!.x, hull[0]!.y);
      for (const point of hull.slice(1)) ctx.lineTo(point.x, point.y);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
  zoom(factor: number): void {
    this.zoomAt(factor, this.width / 2, this.height / 2);
  }
  private zoomAt(factor: number, x: number, y: number): void {
    this.autoFit = false;
    const camera = this.state.camera;
    const previous = camera.zoom;
    camera.zoom = Math.max(0.01, Math.min(20, previous * factor));
    camera.x += (x - this.width / 2) * (1 / previous - 1 / camera.zoom);
    camera.y += (y - this.height / 2) * (1 / previous - 1 / camera.zoom);
    this.drawSoon();
  }
  fit(): void {
    let minX = Infinity,
      minY = Infinity,
      maxX = -Infinity,
      maxY = -Infinity;
    const ids = this.controller.visible.ids;
    const positions = this.state.positions;
    if (ids.size === positions.size) {
      for (const p of positions.values()) {
        minX = Math.min(minX, p.x);
        minY = Math.min(minY, p.y);
        maxX = Math.max(maxX, p.x);
        maxY = Math.max(maxY, p.y);
      }
    } else
      for (const id of ids) {
        const p = positions.get(id);
        if (p) {
          minX = Math.min(minX, p.x);
          minY = Math.min(minY, p.y);
          maxX = Math.max(maxX, p.x);
          maxY = Math.max(maxY, p.y);
        }
      }
    if (!Number.isFinite(minX)) {
      this.state.camera = camera2D();
      this.drawSoon();
      return;
    }
    this.state.camera.x = (minX + maxX) / 2;
    this.state.camera.y = (minY + maxY) / 2;
    this.state.camera.zoom = Math.max(
      0.01,
      Math.min(
        2.5,
        (this.width - Math.min(this.width * 0.3, 144)) / Math.max(100, maxX - minX),
        (this.height - Math.min(this.height * 0.3, 164)) / Math.max(100, maxY - minY),
      ),
    );
    this.drawSoon();
  }
  reset(): void {
    this.state.camera = camera2D();
    this.fit();
  }
  focus(id: string): void {
    this.autoFit = false;
    const p = this.state.positions.get(id);
    if (p) {
      this.state.camera.x = p.x;
      this.state.camera.y = p.y;
      this.state.camera.zoom = Math.max(1, this.state.camera.zoom);
      this.drawSoon();
    }
  }
  pin(id: string): void {
    const p = this.state.positions.get(id);
    if (!p || this.mode !== 'frontier') return;
    p.pinned = !p.pinned;
    this.worker?.postMessage({ type: 'pin', id, ...p });
    this.drawSoon();
  }
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stopWorker();
    this.resize?.disconnect();
    if (this.frame) cancelAnimationFrame(this.frame);
    for (const cleanup of this.cleanup) cleanup();
    this.projected.clear();
    this.points.length = this.onScreen.length = 0;
    this.linkedEdges = undefined;
    this.endpoints.length = 0;
    this.visibility = this.hullVisibility = undefined;
    this.gridFrame = undefined;
    this.cells.clear();
    this.palette.clear();
    this.ink.clear();
    this.sample = undefined;
    this.overview = undefined;
    this.hulls = [];
    this.workerIds = [];
    this.cleanup.length = 0;
    this.canvas?.remove();
  }
}
