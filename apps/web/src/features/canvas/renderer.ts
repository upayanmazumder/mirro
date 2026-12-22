import {
  bounds,
  connectorPath,
  type PathObject,
  type Rect,
  type ShapeObject,
} from "@mirro/board-model";
import { cacheKey, LruCache, MAX_CACHE_BYTES, textHash } from "./bitmap-cache";
import { viewport, zoomBucket, type Camera } from "./camera";
import { paintHighlight, type Highlight } from "./highlight";
import {
  paintConnector,
  paintInitials,
  paintPath,
  paintVoteBadge,
  paintShape,
  STICKY_SHADOW_PAD,
  type Theme,
} from "./draw";
import { appearProgress, appearScale, type ArrangeMotion } from "./motion";
import { paintOverlay, type OverlayState } from "./overlay";
import type { Scene } from "./scene";

export interface RenderState {
  camera: Camera;
  selection: readonly string[];
  editing: string | null;
  overlay: OverlayState;
  motion?: ArrangeMotion;
}

/** Room around a cached shape for its stroke, in canvas units. */
const PAD = 2;
/** Larger bitmaps cost more memory than they save, so such shapes paint directly. */
const MAX_BITMAP_SIDE = 4096;
/** The dot grid spacing, in canvas units. */
const DOT_SPACING = 24;
/** Dots closer than this many screen px turn into noise, so the grid hides. */
const MIN_DOT_GAP = 10;
/** Sticky shadows blur into the board below this zoom, so they are skipped. */
const MIN_SHADOW_ZOOM = 0.3;
/** Author initials are too small to read below this zoom. */
const MIN_INITIALS_ZOOM = 0.6;

/** Room around a cached shape: its stroke, plus the shadow of a sticky. */
function padOf(object: ShapeObject, shadow: boolean): number {
  if (shadow && object.type === "sticky") return STICKY_SHADOW_PAD;
  return Math.max(PAD, (object.style.strokeWidth ?? 0) / 2 + 1);
}

/**
 * The time one frame may spend on drawing new bitmaps, in ms. A zoom step can make every visible
 * object need a new bitmap, so the rest wait for the next frames and show their old bitmap scaled.
 */
const RASTER_BUDGET_MS = 8;

/** Hashes what a bitmap shows. The result depends only on the object, so one object is hashed once. */
const contentHashes = new WeakMap<ShapeObject, string[]>();

function contentHash(
  object: ShapeObject,
  showText: boolean,
  shadow: boolean,
): string {
  const slot = Number(showText) * 2 + Number(shadow);
  const known = contentHashes.get(object) ?? [];
  // The style joins the hash, so a color change also makes a new bitmap.
  known[slot] ??= textHash(
    `${object.type}|${showText ? object.text : ""}|${JSON.stringify(object.style)}|${shadow}`,
  );
  contentHashes.set(object, known);
  return known[slot];
}

function context(canvas: HTMLCanvasElement): CanvasRenderingContext2D | null {
  return canvas.getContext("2d");
}

/**
 * Paints the base canvas from cached shape bitmaps and the overlay canvas from gesture state.
 * It paints on the next animation frame, and only after something marked it dirty.
 */
export class Renderer {
  private readonly cache = new LruCache<HTMLCanvasElement>(MAX_CACHE_BYTES);
  /** The cache key of each object's newest bitmap, at any zoom bucket. Frames past the budget draw it. */
  private readonly newest = new Map<string, string>();
  /** When the current frame stops drawing new bitmaps. */
  private rasterDeadline = Infinity;
  /** How many bitmaps the current frame left for the next frames. */
  private deferred = 0;
  private frame: number | undefined;
  private width = 0;
  private height = 0;
  private ratio = 1;
  private highlight: Highlight | null = null;
  private highlightTimer: number | undefined;
  private authorLabel: (userId: string) => string | null = () => null;
  private voteCount: (id: string) => number = () => 0;

  constructor(
    private readonly base: HTMLCanvasElement,
    private readonly top: HTMLCanvasElement,
    private readonly scene: Scene,
    private readonly state: () => RenderState,
    private theme: Theme,
  ) {}

  /** Repaints with new colors. Cached bitmaps hold frame and text colors, so they go too. */
  setTheme(theme: Theme): void {
    this.theme = theme;
    this.cache.clear();
    this.newest.clear();
    this.invalidate();
  }

  /** Outlines the objects in the accent color until `until`, a performance.now() time. */
  setHighlight(ids: readonly string[], until: number): void {
    this.highlight =
      ids.length === 0
        ? null
        : { ids: new Set(ids), start: performance.now(), until };
    this.invalidate();
  }

  /** Sets who made each sticky, as the short label that shows in its corner. */
  setAuthorLabel(label: (userId: string) => string | null): void {
    this.authorLabel = label;
    this.invalidate();
  }

  /** Sets how many votes each sticky shows. It is zero outside a vote. */
  setVoteCount(count: (id: string) => number): void {
    this.voteCount = count;
    this.invalidate();
  }

  get size(): { width: number; height: number } {
    return { width: this.width, height: this.height };
  }

  resize(width: number, height: number, ratio: number): void {
    this.width = width;
    this.height = height;
    this.ratio = ratio;
    for (const canvas of [this.base, this.top]) {
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
    }
    this.invalidate();
  }

  /** Drops the cached bitmaps of changed objects. */
  forget(ids: Iterable<string>): void {
    for (const id of ids) {
      this.cache.deletePrefix(`${id}|`);
      this.newest.delete(id);
    }
    this.invalidate();
  }

  invalidate(): void {
    this.frame ??= requestAnimationFrame(() => {
      this.frame = undefined;
      this.paint();
    });
  }

  dispose(): void {
    if (this.frame !== undefined) cancelAnimationFrame(this.frame);
    this.frame = undefined;
    window.clearTimeout(this.highlightTimer);
    this.cache.clear();
    this.newest.clear();
  }

  private paint(): void {
    const state = this.state();
    const { camera, motion } = state;
    const now = performance.now();
    this.rasterDeadline = now + RASTER_BUDGET_MS;
    this.deferred = 0;
    const moving = motion?.advance(now) ?? false;
    const wall = Date.now();
    let appearing = false;
    const base = context(this.base);
    const top = context(this.top);
    if (base === null || top === null) return;
    const scale = camera.zoom * this.ratio;
    base.setTransform(1, 0, 0, 1, 0, 0);
    base.clearRect(0, 0, this.base.width, this.base.height);
    const view = viewport(camera, this.width, this.height);
    this.paintDots(base, view, camera, scale);
    base.setTransform(scale, 0, 0, scale, -camera.x * scale, -camera.y * scale);
    for (const object of this.scene.inRect(view)) {
      if (object.type === "connector")
        paintConnector(
          base,
          connectorPath(object, this.scene.get),
          this.theme.ink,
          object.style.strokeWidth,
        );
      else {
        const offset = moving && motion ? motion.offset(object.id, now) : null;
        const placed =
          offset === null
            ? object
            : { ...object, x: object.x + offset.x, y: object.y + offset.y };
        const progress = appearProgress(object.createdAt, wall);
        if (progress < 1) appearing = true;
        this.paintCached(
          base,
          placed,
          scale,
          state.editing !== object.id,
          camera.zoom,
          progress,
        );
      }
    }
    if (moving || appearing || this.deferred > 0) this.invalidate();
    top.setTransform(1, 0, 0, 1, 0, 0);
    top.clearRect(0, 0, this.top.width, this.top.height);
    top.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
    const selected = state.selection.flatMap((id) => this.scene.get(id) ?? []);
    paintOverlay(
      top,
      camera,
      selected,
      this.scene.get,
      state.overlay,
      this.theme,
    );
    if (this.highlight !== null) {
      const place = (id: string) => {
        const object = this.scene.get(id);
        if (object === undefined) return null;
        const box = bounds(object);
        const offset = moving && motion ? motion.offset(id, now) : null;
        return offset === null
          ? box
          : { ...box, x: box.x + offset.x, y: box.y + offset.y };
      };
      const next = paintHighlight(
        top,
        camera,
        this.highlight,
        now,
        place,
        this.theme.accent,
      );
      window.clearTimeout(this.highlightTimer);
      if (next === null) this.highlight = null;
      else if (next === 0) this.invalidate();
      else
        this.highlightTimer = window.setTimeout(() => this.invalidate(), next);
    }
  }

  /** Paints the dot grid in device pixels, so each dot stays 1 px in radius at any zoom. */
  private paintDots(
    ctx: CanvasRenderingContext2D,
    view: Rect,
    camera: Camera,
    scale: number,
  ): void {
    if (DOT_SPACING * camera.zoom < MIN_DOT_GAP) return;
    const radius = this.ratio;
    ctx.fillStyle = this.theme.dot;
    ctx.beginPath();
    const startX = Math.ceil(view.x / DOT_SPACING) * DOT_SPACING;
    const startY = Math.ceil(view.y / DOT_SPACING) * DOT_SPACING;
    for (let y = startY; y <= view.y + view.h; y += DOT_SPACING) {
      const py = (y - camera.y) * scale;
      for (let x = startX; x <= view.x + view.w; x += DOT_SPACING) {
        const px = (x - camera.x) * scale;
        ctx.rect(px - radius, py - radius, radius * 2, radius * 2);
      }
    }
    ctx.fill();
  }

  /**
   * Returns the object's bitmap at the bucket, or "direct" when the shape should paint without one.
   * Past the frame's budget it returns an older bitmap of the same content, or "later" when none exists.
   */
  private bitmap(
    object: ShapeObject,
    bucket: number,
    showText: boolean,
    shadow: boolean,
  ): HTMLCanvasElement | "direct" | "later" {
    const pad = padOf(object, shadow);
    const width = Math.ceil((object.w + pad * 2) * bucket);
    const height = Math.ceil((object.h + pad * 2) * bucket);
    if (width > MAX_BITMAP_SIDE || height > MAX_BITMAP_SIDE) return "direct";
    const content = contentHash(object, showText, shadow);
    const key = cacheKey(object.id, content, object.w, object.h, bucket);
    const cached = this.cache.get(key);
    if (cached !== undefined) return cached;
    if (performance.now() > this.rasterDeadline) {
      this.deferred += 1;
      // Only a bitmap of the same content and size may stand in, so a scaled one never shows old text.
      const older = this.newest.get(object.id);
      const same =
        older !== undefined &&
        older.startsWith(`${object.id}|${content}|${object.w}|${object.h}|`);
      return (same ? this.cache.get(older) : undefined) ?? "later";
    }
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = context(canvas);
    if (ctx === null) return "direct";
    ctx.scale(bucket, bucket);
    ctx.translate(pad, pad);
    paintShape(ctx, object, this.theme, showText, shadow);
    this.cache.set(key, canvas, width * height * 4);
    this.newest.set(object.id, key);
    return canvas;
  }

  private paintCached(
    ctx: CanvasRenderingContext2D,
    object: ShapeObject | PathObject,
    scale: number,
    showText: boolean,
    zoom: number,
    appear = 1,
  ): void {
    const shadow = zoom >= MIN_SHADOW_ZOOM;
    const bitmap =
      object.type === "path"
        ? "direct"
        : this.bitmap(object, zoomBucket(scale), showText, shadow);
    const initials =
      object.type === "path" || zoom < MIN_INITIALS_ZOOM
        ? null
        : this.authorLabel(object.createdBy);
    // An unrotated bitmap needs no transform state. This keeps a frame with thousands of objects cheap.
    if (
      bitmap instanceof HTMLCanvasElement &&
      object.type !== "path" &&
      object.rotation === 0 &&
      appear === 1 &&
      initials === null
    ) {
      const pad = padOf(object, shadow);
      ctx.drawImage(
        bitmap,
        object.x - pad,
        object.y - pad,
        object.w + pad * 2,
        object.h + pad * 2,
      );
      return;
    }
    if (bitmap === "later") return;
    ctx.save();
    ctx.translate(object.x + object.w / 2, object.y + object.h / 2);
    ctx.rotate((object.rotation * Math.PI) / 180);
    if (appear < 1) {
      ctx.globalAlpha = appear;
      const grow = appearScale(appear);
      ctx.scale(grow, grow);
    }
    ctx.translate(-object.w / 2, -object.h / 2);
    if (object.type === "path") paintPath(ctx, object, this.theme);
    else {
      const pad = padOf(object, shadow);
      if (bitmap === "direct")
        paintShape(ctx, object, this.theme, showText, shadow);
      else
        ctx.drawImage(
          bitmap,
          -pad,
          -pad,
          object.w + pad * 2,
          object.h + pad * 2,
        );
      if (initials !== null) paintInitials(ctx, object, initials);
      const votes = this.voteCount(object.id);
      if (votes > 0) paintVoteBadge(ctx, object, votes, this.theme, zoom);
    }
    ctx.restore();
  }
}
