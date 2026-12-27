/**
 * 2D pan/zoom camera mapping between screen pixels (CSS px) and map world cells (600x400).
 */
export class Camera {
  /** World coordinates at viewport center */
  x = 300;
  y = 200;
  zoom = 1.8;
  minZoom = 0.6;
  maxZoom = 14;
  viewportW = 1280;
  viewportH = 720;

  setViewport(w: number, h: number): void {
    this.viewportW = Math.max(1, w);
    this.viewportH = Math.max(1, h);
  }

  /**
   * Fits the map cleanly inside the usable viewport between the top bar and bottom HUD.
   */
  fitToMap(mapW: number, mapH: number, padTop = 64, padBottom = 128, padSide = 28): void {
    const availW = Math.max(120, this.viewportW - padSide * 2);
    const availH = Math.max(120, this.viewportH - padTop - padBottom);
    this.zoom = Math.min(availW / mapW, availH / mapH);
    this.minZoom = Math.max(0.4, this.zoom * 0.65);

    // Shift camera center slightly so the map visually centers inside [padTop, viewportH - padBottom]
    const verticalOffsetPx = (padBottom - padTop) * 0.5;
    this.x = mapW * 0.5;
    this.y = mapH * 0.5 + verticalOffsetPx / this.zoom;
    this.clamp(mapW, mapH);
  }

  screenToWorld(sx: number, sy: number): { x: number; y: number } {
    return {
      x: (sx - this.viewportW * 0.5) / this.zoom + this.x,
      y: (sy - this.viewportH * 0.5) / this.zoom + this.y,
    };
  }

  worldToScreen(wx: number, wy: number): { x: number; y: number } {
    return {
      x: (wx - this.x) * this.zoom + this.viewportW * 0.5,
      y: (wy - this.y) * this.zoom + this.viewportH * 0.5,
    };
  }

  zoomAt(sx: number, sy: number, factor: number, mapW: number, mapH: number): void {
    const before = this.screenToWorld(sx, sy);
    this.zoom = Math.min(this.maxZoom, Math.max(this.minZoom, this.zoom * factor));
    const after = this.screenToWorld(sx, sy);
    this.x += before.x - after.x;
    this.y += before.y - after.y;
    this.clamp(mapW, mapH);
  }

  panByScreenDelta(dx: number, dy: number, mapW: number, mapH: number): void {
    this.x -= dx / this.zoom;
    this.y -= dy / this.zoom;
    this.clamp(mapW, mapH);
  }

  clamp(mapW: number, mapH: number): void {
    const margin = 80 / this.zoom;
    this.x = Math.min(mapW + margin, Math.max(-margin, this.x));
    this.y = Math.min(mapH + margin, Math.max(-margin, this.y));
  }
}
