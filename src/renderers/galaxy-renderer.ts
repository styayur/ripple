import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  Float32BufferAttribute,
  LineBasicMaterial,
  LineSegments,
  PerspectiveCamera,
  Points,
  PointsMaterial,
  Raycaster,
  Scene,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { GraphRenderer, RendererEvents } from './renderer-interface';
import type { WorkspaceController } from '../workspace/workspace-controller';
import type { ViewState } from '../core/graph-model';
import { hashId } from '../core/graph-algorithms';

export class GalaxyGraphRenderer implements GraphRenderer {
  readonly mode = 'galaxy' as const;
  private renderer: WebGLRenderer | undefined;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(55, 1, 0.1, 1_000_000);
  private controls: OrbitControls | undefined;
  private points: Points<BufferGeometry, PointsMaterial> | undefined;
  private lines: LineSegments<BufferGeometry, LineBasicMaterial> | undefined;
  private selection: Points<BufferGeometry, PointsMaterial> | undefined;
  private sprite: CanvasTexture | undefined;
  private highlights: LineSegments<BufferGeometry, LineBasicMaterial> | undefined;
  private ids: readonly string[] = [];
  private revision = -1;
  private visibleIdentity: ReadonlySet<string> | undefined;
  private resize: ResizeObserver | undefined;
  private frame = 0;
  private disposed = false;
  private readonly cleanup: (() => void)[] = [];
  private readonly state: ViewState;
  constructor(
    private readonly controller: WorkspaceController,
    private readonly events: RendererEvents,
  ) {
    this.state = controller.views.get('galaxy')!;
  }
  mount(container: HTMLElement): void {
    const contextStarted = performance.now();
    const canvas = container.ownerDocument.createElement('canvas');
    canvas.className = 'ripple-canvas ripple-galaxy';
    canvas.tabIndex = 0;
    canvas.setAttribute(
      'aria-label',
      this.events.label ??
        'Galaxy 3D graph. Drag to orbit, right drag to pan, wheel to zoom. Use toolbar and node list for keyboard navigation.',
    );
    container.append(canvas);
    try {
      this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: false });
    } catch {
      canvas.remove();
      throw new Error('Galaxy requires WebGL 2. Choose Frontier, Dense or Cluster on this device.');
    }
    this.renderer.setPixelRatio(
      Math.min(2, canvas.ownerDocument.defaultView?.devicePixelRatio ?? 1),
    );
    canvas.dataset.contextMs = (performance.now() - contextStarted).toFixed(2);
    const point = canvas.ownerDocument.createElement('canvas');
    point.width = point.height = 32;
    const brush = point.getContext('2d')!;
    brush.fillStyle = '#fff';
    brush.arc(16, 16, 15, 0, 2 * Math.PI);
    brush.fill();
    this.sprite = new CanvasTexture(point);
    const box = container.getBoundingClientRect();
    this.camera.aspect = Math.max(1, box.width) / Math.max(1, box.height);
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(Math.max(1, box.width), Math.max(1, box.height), false);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = false;
    this.controls.minDistance = 5;
    this.controls.maxDistance = 300_000;
    this.controls.addEventListener('change', this.changed);
    const stored = this.state.camera;
    this.camera.position.set(stored.x, stored.y, stored.z);
    this.controls.target.set(stored.targetX, stored.targetY, stored.targetZ);
    this.controls.update();
    const down = { x: 0, y: 0 };
    const pointerDown = (event: PointerEvent) => {
      down.x = event.clientX;
      down.y = event.clientY;
    };
    const pointerUp = (event: PointerEvent) => {
      if (
        event.button !== 0 ||
        Math.hypot(event.clientX - down.x, event.clientY - down.y) > 5 ||
        !this.points
      )
        return;
      const box = canvas.getBoundingClientRect();
      const pointer = new Vector2(
        ((event.clientX - box.left) / box.width) * 2 - 1,
        (-(event.clientY - box.top) / box.height) * 2 + 1,
      );
      const ray = new Raycaster();
      ray.params.Points = {
        threshold: Math.max(
          3,
          (this.camera.position.distanceTo(this.controls!.target) / box.height) * 7,
        ),
      };
      ray.setFromCamera(pointer, this.camera);
      const hit = ray.intersectObject(this.points)[0];
      const id = hit?.index === undefined ? undefined : this.ids[hit.index];
      if (id) {
        this.events.pick(id, event.ctrlKey || event.metaKey);
        if (!event.ctrlKey && !event.metaKey && !event.altKey) this.events.open(id);
      }
    };
    const lost = (event: Event) => {
      event.preventDefault();
      this.events.error('Galaxy WebGL context was lost. Switch to a 2D mode, then retry Galaxy.');
    };
    canvas.addEventListener('pointerdown', pointerDown);
    canvas.addEventListener('pointerup', pointerUp);
    canvas.addEventListener('webglcontextlost', lost);
    const keys = (event: KeyboardEvent) => {
      if (event.key === '0') this.fit();
      else if (['+', '=', '-'].includes(event.key)) this.zoom(event.key === '-' ? 0.8 : 1.25);
      else if (event.key.startsWith('Arrow') && this.controls) {
        const horizontal = event.key === 'ArrowLeft' || event.key === 'ArrowRight';
        const amount = (event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? 1 : -1) * 0.13;
        this.camera.position
          .sub(this.controls.target)
          .applyAxisAngle(new Vector3(horizontal ? 0 : 1, horizontal ? 1 : 0, 0), amount)
          .add(this.controls.target);
        this.controls.update();
      } else return;
      event.preventDefault();
    };
    canvas.addEventListener('keydown', keys);
    this.cleanup.push(() => {
      canvas.removeEventListener('pointerdown', pointerDown);
      canvas.removeEventListener('pointerup', pointerUp);
      canvas.removeEventListener('webglcontextlost', lost);
      canvas.removeEventListener('keydown', keys);
    });
    this.resize = new ResizeObserver(() => {
      const box = container.getBoundingClientRect();
      this.camera.aspect = Math.max(1, box.width) / Math.max(1, box.height);
      this.camera.updateProjectionMatrix();
      this.renderer?.setSize(Math.max(1, box.width), Math.max(1, box.height), false);
      this.drawSoon();
    });
    this.resize.observe(container);
    this.update();
  }
  private changed = (): void => {
    if (this.disposed || !this.controls) return;
    Object.assign(this.state.camera, {
      x: this.camera.position.x,
      y: this.camera.position.y,
      z: this.camera.position.z,
      targetX: this.controls.target.x,
      targetY: this.controls.target.y,
      targetZ: this.controls.target.z,
      zoom: this.camera.zoom,
    });
    this.drawSoon();
  };
  update(): void {
    if (this.disposed || !this.renderer) return;
    const css = getComputedStyle(this.renderer.domElement);
    this.renderer.setClearColor(
      new Color(css.getPropertyValue('--background-primary').trim() || '#20252b'),
    );
    if (
      this.revision !== this.controller.layoutRevision ||
      this.visibleIdentity !== this.controller.visible.ids
    ) {
      const geometryStarted = performance.now();
      this.clearObjects();
      this.revision = this.controller.layoutRevision;
      this.visibleIdentity = this.controller.visible.ids;
      this.ids = [...this.controller.visible.ids];
      const coordinates = new Float32Array(this.ids.length * 3),
        colors = new Float32Array(coordinates.length);
      const palette = new Map<string | number, Color>();
      let i = 0;
      for (const id of this.ids) {
        const p = this.state.positions.get(id)!;
        coordinates[i] = p.x;
        coordinates[i + 1] = p.y;
        coordinates[i + 2] = p.z;
        const custom = this.controller.colors.get(id);
        const key = custom ?? hashId(this.controller.analysis.communities.get(id) ?? id) % 360;
        let color = palette.get(key);
        if (!color) {
          color =
            typeof key === 'string' ? new Color(key) : new Color().setHSL(key / 360, 0.5, 0.65);
          palette.set(key, color);
        }
        colors[i++] = color.r;
        colors[i++] = color.g;
        colors[i++] = color.b;
      }
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', new BufferAttribute(coordinates, 3));
      geometry.setAttribute('color', new BufferAttribute(colors, 3));
      geometry.computeBoundingSphere();
      this.points = new Points(
        geometry,
        new PointsMaterial({
          size: 9,
          map: this.sprite!,
          alphaTest: 0.4,
          sizeAttenuation: true,
          vertexColors: true,
        }),
      );
      this.scene.add(this.points);
      const edges = this.controller.visible.edges;
      const count = Math.min(edges.length, this.ids.length > 10_000 ? 5000 : 100000);
      const links = new Float32Array(count * 6);
      for (let j = 0; j < count; j++) {
        const e = edges[j]!,
          a = this.state.positions.get(e.source)!,
          b = this.state.positions.get(e.target)!;
        links[6 * j] = a.x;
        links[6 * j + 1] = a.y;
        links[6 * j + 2] = a.z;
        links[6 * j + 3] = b.x;
        links[6 * j + 4] = b.y;
        links[6 * j + 5] = b.z;
      }
      const lineGeometry = new BufferGeometry();
      lineGeometry.setAttribute('position', new BufferAttribute(links, 3));
      this.lines = new LineSegments(
        lineGeometry,
        new LineBasicMaterial({ color: 0x7d95a8, transparent: true, opacity: 0.18 }),
      );
      this.scene.add(this.lines);
      this.renderer.domElement.dataset.geometryMs = (performance.now() - geometryStarted).toFixed(
        2,
      );
      if (this.ids.length && !this.state.initialized) {
        this.state.initialized = true;
        this.fit();
      }
    }
    if (this.highlights) {
      this.scene.remove(this.highlights);
      this.highlights.geometry.dispose();
      this.highlights.material.dispose();
      this.highlights = undefined;
    }
    if (this.controller.selected.size) {
      const segments: number[] = [];
      const candidates =
        this.controller.selected.size === 1 && !this.controller.route.size
          ? this.controller.connections(this.controller.selected.values().next().value!)
          : this.controller.visible.edges;
      for (const edge of candidates) {
        if (segments.length >= 30000) break;
        if (
          this.controller.selected.has(edge.source) ||
          this.controller.selected.has(edge.target) ||
          (this.controller.route.has(edge.source) && this.controller.route.has(edge.target))
        ) {
          for (const id of [edge.source, edge.target]) {
            const p = this.state.positions.get(id)!;
            segments.push(p.x, p.y, p.z);
          }
        }
      }
      const data = new BufferGeometry();
      data.setAttribute('position', new Float32BufferAttribute(segments, 3));
      this.highlights = new LineSegments(
        data,
        new LineBasicMaterial({
          color: css.getPropertyValue('--interactive-accent').trim() || '#187d75',
        }),
      );
      this.scene.add(this.highlights);
    }
    if (this.selection) {
      this.scene.remove(this.selection);
      this.selection.geometry.dispose();
      this.selection.material.dispose();
      this.selection = undefined;
    }
    const selected: number[] = [];
    for (const id of new Set([...this.controller.selected, ...this.controller.route])) {
      const p = this.state.positions.get(id);
      if (p && this.controller.visible.ids.has(id)) selected.push(p.x, p.y, p.z);
    }
    if (selected.length) {
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', new Float32BufferAttribute(selected, 3));
      this.selection = new Points(
        geometry,
        new PointsMaterial({
          size: 16,
          map: this.sprite!,
          alphaTest: 0.4,
          color: new Color(css.getPropertyValue('--text-normal').trim() || '#ffffff'),
          sizeAttenuation: true,
        }),
      );
      this.scene.add(this.selection);
    }
    this.renderer.domElement.dataset.mode = 'galaxy';
    this.renderer.domElement.dataset.visibleCount = String(this.ids.length);
    this.renderer.domElement.dataset.drawnNodes = String(this.ids.length);
    this.renderer.domElement.dataset.drawnEdges = String(
      (this.lines?.geometry.getAttribute('position').count ?? 0) / 2,
    );
    this.renderer.domElement.dataset.rendering = 'webgl-3d';
    this.drawSoon();
  }
  private drawSoon(): void {
    if (!this.frame && !this.disposed)
      this.frame = requestAnimationFrame(() => {
        this.frame = 0;
        if (this.renderer) {
          const started = performance.now();
          this.renderer.render(this.scene, this.camera);
          this.renderer.domElement.dataset.drawMs = (performance.now() - started).toFixed(2);
          this.renderer.domElement.dataset.firstDrawMs ??= this.renderer.domElement.dataset.drawMs;
          this.renderer.domElement.dataset.triangles = String(this.renderer.info.render.triangles);
        }
      });
  }
  zoom(factor: number): void {
    if (!this.controls) return;
    this.camera.position
      .sub(this.controls.target)
      .multiplyScalar(1 / factor)
      .add(this.controls.target);
    this.controls.update();
    this.changed();
  }
  fit(): void {
    if (!this.controls) return;
    const sphere = this.points?.geometry.boundingSphere;
    const center = sphere?.center ?? new Vector3();
    const radius = Math.max(60, sphere?.radius ?? 60);
    this.controls.target.copy(center);
    const aspect = Math.max(0.3, this.camera.aspect);
    const distance = ((radius / Math.sin((55 * Math.PI) / 360)) * 1.3) / Math.min(1, aspect);
    this.camera.position
      .copy(center)
      .add(new Vector3(0.35, 0.25, 1).normalize().multiplyScalar(distance));
    this.controls.update();
    this.changed();
  }
  reset(): void {
    this.fit();
  }
  focus(id: string): void {
    const p = this.state.positions.get(id);
    if (!p || !this.controls) return;
    const delta = new Vector3(p.x, p.y, p.z).sub(this.controls.target);
    this.controls.target.add(delta);
    this.camera.position.add(delta);
    this.controls.update();
    this.changed();
  }
  pin(_id: string): void {
    this.events.notice('Galaxy uses a fixed 3D layout. Pinning is available in Frontier.');
  }
  private clearObjects(): void {
    for (const object of [this.points, this.lines, this.selection, this.highlights])
      if (object) {
        this.scene.remove(object);
        object.geometry.dispose();
        object.material.dispose();
      }
    this.points = undefined;
    this.lines = undefined;
    this.selection = undefined;
    this.highlights = undefined;
  }
  dispose(): void {
    if (this.disposed) return;
    this.changed();
    this.disposed = true;
    if (this.frame) cancelAnimationFrame(this.frame);
    this.resize?.disconnect();
    for (const cleanup of this.cleanup) cleanup();
    this.controls?.removeEventListener('change', this.changed);
    this.controls?.dispose();
    this.clearObjects();
    this.sprite?.dispose();
    this.renderer?.dispose();
    try {
      this.renderer?.forceContextLoss();
    } catch {
      this.events.notice(
        'WebGL context release failed. Close this tab to release remaining graphics resources.',
      );
    }
    this.renderer?.domElement.remove();
    this.renderer = undefined;
    this.cleanup.length = 0;
    this.ids = [];
    this.visibleIdentity = undefined;
    this.sprite = undefined;
    this.controls = undefined;
  }
}
