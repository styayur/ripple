// A separate transparent point layer avoids synchronously reading back pending edge strokes.
export class Overview {
  private spans: number[][] = [];
  private readonly pixels: Uint32Array;
  private readonly layer: CanvasRenderingContext2D;
  private readonly image: ImageData;
  private readonly width: number;
  private readonly height: number;
  private readonly scale: number;
  constructor(
    private readonly context: CanvasRenderingContext2D,
    private readonly palette: Map<string, number>,
    private readonly sample: CanvasRenderingContext2D,
  ) {
    const canvas = context.canvas;
    this.width = canvas.width;
    this.height = canvas.height;
    this.scale = context.getTransform().a;
    const surface = canvas.ownerDocument.createElement('canvas');
    surface.width = this.width;
    surface.height = this.height;
    this.layer = surface.getContext('2d', { willReadFrequently: true })!;
    this.image = this.layer.createImageData(this.width, this.height);
    this.pixels = new Uint32Array(this.image.data.buffer);
  }
  private color(style: string) {
    let ink = this.palette.get(style);
    if (ink === undefined) {
      this.sample.fillStyle = style;
      this.sample.fillRect(0, 0, 1, 1);
      ink = new Uint32Array(this.sample.getImageData(0, 0, 1, 1).data.buffer)[0]!;
      this.palette.set(style, ink);
    }
    return ink;
  }
  // The low-zoom Dense layer is a batch of identical squares. Retain
  // subpixel coordinates separately for picking until the next frame.
  squares(xy: Float64Array, style: string) {
    const radius = Math.max(1, Math.round(this.scale * 2));
    const ink = this.color(style);
    let drawn = 0;
    for (let i = 0; i < xy.length; i += 2) {
      if (Number.isNaN(xy[i])) continue;
      drawn++;
      const cx = Math.round(xy[i]! * this.scale),
        cy = Math.round(xy[i + 1]! * this.scale);
      const left = Math.max(0, cx - radius),
        right = Math.min(this.width, cx + radius);
      const bottom = Math.min(this.height, cy + radius);
      for (let row = Math.max(0, cy - radius); row < bottom; row++) {
        const offset = row * this.width;
        for (let x = left; x < right; x++) this.pixels[offset + x] = ink;
      }
    }
    return drawn;
  }
  paint(x: number, y: number, r: number, style: string, square: boolean) {
    const ink = this.color(style);
    const radius = Math.max(1, Math.round(this.scale * r)),
      cx = Math.round(x * this.scale),
      cy = Math.round(y * this.scale);
    // All points of the same integer radius have identical scanline spans.
    const spans = (this.spans[radius] ??= Array.from({ length: radius * 2 }, (_, i) =>
      Math.round(Math.sqrt(radius * radius - (i - radius + 0.5) ** 2)),
    ));
    for (let dy = -radius; dy < radius; dy++) {
      const row = cy + dy;
      if (row < 0 || row >= this.height) continue;
      const half = square ? radius : spans[dy + radius]!;
      const end = row * this.width + Math.min(this.width, cx + half);
      for (let i = row * this.width + Math.max(0, cx - half); i < end; i++) this.pixels[i] = ink;
    }
  }
  reset() {
    if (
      this.context.canvas.width !== this.width ||
      this.context.canvas.height !== this.height ||
      this.context.getTransform().a !== this.scale
    )
      return false;
    this.pixels.fill(0);
    return true;
  }
  finish() {
    this.layer.putImageData(this.image, 0, 0);
    this.context.save();
    this.context.resetTransform();
    this.context.drawImage(this.layer.canvas, 0, 0);
    this.context.restore();
  }
}
