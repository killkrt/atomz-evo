/**
 * The camera: orthographic, orbiting the island. Free rotation, limited tilt,
 * zoom towards the pointer with a pan that keeps the island in reach, inertia
 * after a drag, an animated reset, and automatic framing of the island in the
 * part of the screen the interface leaves free.
 */

import * as THREE from 'three';

export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface CameraPose {
  yaw: number;
  pitch: number;
  zoom: number;
}

export const MIN_PITCH = 0.66;
export const MAX_PITCH = 1.3;
export const MIN_ZOOM = 0.8;
export const MAX_ZOOM = 3.2;
export const DEFAULT_POSE: CameraPose = { yaw: Math.PI / 4, pitch: 1.0, zoom: 1 };
/** The view behind the menus: a little lower and further out, turning slowly. */
export const MENU_POSE: CameraPose = { yaw: Math.PI / 4, pitch: 0.86, zoom: 0.86 };

/** Inertia fades with this time constant (ms). */
const COAST = 260;
const RESET_MS = 520;

export class CameraRig {
  readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 400);
  private pose: CameraPose = { ...DEFAULT_POSE };
  private targetZoom = 1;
  /** Offset of the point the camera orbits, from the island centre. */
  private readonly pan = new THREE.Vector3();
  private readonly velocity = { yaw: 0, pitch: 0 };
  private coasting = false;
  private reset: {
    from: CameraPose;
    fromPan: THREE.Vector3;
    to: CameraPose;
    t: number;
    ms: number;
  } | null = null;
  private centre = new THREE.Vector3();
  private radius = 1;
  private outline: THREE.Vector3[] = [];
  private insets: Insets = { top: 0, right: 0, bottom: 0, left: 0 };
  private targetInsets: Insets = { top: 0, right: 0, bottom: 0, left: 0 };
  private width = 1;
  private height = 1;
  /** Called after every change of the view. */
  onChange: () => void = () => {};

  /** The island to frame: its centre, radius and the corners of its outline. */
  frame(centre: THREE.Vector3, radius: number, outline: THREE.Vector3[]): void {
    this.centre.copy(centre);
    this.radius = radius;
    this.outline = outline;
    this.apply();
  }

  setViewport(width: number, height: number): void {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.apply();
  }

  setInsets(insets: Insets, immediate: boolean): void {
    this.targetInsets = { ...insets };
    if (immediate) {
      this.insets = { ...insets };
      this.apply();
    }
  }

  get current(): CameraPose {
    return { ...this.pose };
  }

  /** Whether the view has stopped moving. */
  get settled(): boolean {
    const a = this.insets;
    const b = this.targetInsets;
    return (
      !this.coasting &&
      this.reset === null &&
      (this.pose.zoom > 1.001 || this.pan.lengthSq() === 0) &&
      Math.abs(this.pose.zoom - this.targetZoom) < 1e-4 &&
      a.top === b.top &&
      a.right === b.right &&
      a.bottom === b.bottom &&
      a.left === b.left
    );
  }

  /** Sets the pose at once (debug, tests). */
  set(pose: Partial<CameraPose>): void {
    this.stop();
    this.zoomPoint = null;
    this.pose = {
      yaw: pose.yaw ?? this.pose.yaw,
      pitch: clamp(pose.pitch ?? this.pose.pitch, MIN_PITCH, MAX_PITCH),
      zoom: clamp(pose.zoom ?? this.pose.zoom, MIN_ZOOM, MAX_ZOOM),
    };
    this.targetZoom = this.pose.zoom;
    if (this.pose.zoom <= 1) this.pan.set(0, 0, 0);
    this.apply();
  }

  /** Back to the default view: animated, or at once. */
  resetView(animated: boolean): void {
    this.easeTo(DEFAULT_POSE, animated);
  }

  /**
   * Eases to a pose, turning the short way round, and back to the middle of the
   * island. `ms` is the length of the move.
   */
  easeTo(pose: CameraPose, animated: boolean, ms = RESET_MS): void {
    if (!animated) {
      this.pan.set(0, 0, 0);
      this.set(pose);
      return;
    }
    this.stop();
    const turns = Math.round((this.pose.yaw - pose.yaw) / (Math.PI * 2));
    this.reset = {
      from: { ...this.pose },
      fromPan: this.pan.clone(),
      to: { ...pose, yaw: pose.yaw + turns * Math.PI * 2 },
      t: 0,
      ms,
    };
  }

  /** Turns the view without counting as a move of the player (the slow turn behind the menus). */
  turn(dYaw: number): void {
    if (this.reset || this.coasting) return;
    this.pose.yaw += dYaw;
    this.apply();
  }

  /** A drag by the pointer, in CSS pixels: rotates and tilts. */
  drag(dx: number, dy: number, dt: number): void {
    this.reset = null;
    const dYaw = -dx * 0.008;
    const dPitch = dy * 0.006;
    this.pose.yaw += dYaw;
    this.pose.pitch = clamp(this.pose.pitch + dPitch, MIN_PITCH, MAX_PITCH);
    // Velocity for the coast after release, smoothed over the last moves.
    const k = Math.min(1, dt / 50);
    const t = Math.max(8, dt);
    this.velocity.yaw = this.velocity.yaw * (1 - k) + (dYaw / t) * k;
    this.velocity.pitch = this.velocity.pitch * (1 - k) + (dPitch / t) * k;
    this.coasting = false;
    this.apply();
  }

  /** The drag ended: keep turning for a moment if it was quick. */
  release(msSinceLastMove: number): void {
    const fresh = msSinceLastMove < 80;
    const speed = Math.hypot(this.velocity.yaw, this.velocity.pitch);
    this.coasting = fresh && speed > 0.00025;
    if (!this.coasting) this.velocity.yaw = this.velocity.pitch = 0;
  }

  /** Stops any coasting or reset, e.g. when a new drag begins. A zoom in progress carries on. */
  stop(): void {
    this.coasting = false;
    this.velocity.yaw = this.velocity.pitch = 0;
    this.reset = null;
  }

  /**
   * Zooms by `factor` keeping the point under the screen position (CSS pixels
   * in the canvas) where it is. `smooth` eases into it (mouse wheel).
   */
  zoomAt(factor: number, sx: number, sy: number, smooth: boolean): void {
    this.reset = null;
    const next = clamp(this.targetZoom * factor, MIN_ZOOM, MAX_ZOOM);
    if (next === this.targetZoom) return;
    this.targetZoom = next;
    if (!smooth) this.zoomTo(next, sx, sy);
    else this.zoomPoint = { x: sx, y: sy };
  }

  private zoomPoint: { x: number; y: number } | null = null;

  private zoomTo(zoom: number, sx: number, sy: number): void {
    const before = this.screenToPlane(sx, sy);
    this.pose.zoom = zoom;
    this.apply();
    const after = this.screenToPlane(sx, sy);
    this.pan.add(before.sub(after));
    this.limitPan();
    this.apply();
  }

  /** Moves the view with the pointer (two-finger drag), in CSS pixels. */
  panBy(dx: number, dy: number): void {
    const a = this.screenToPlane(0, 0);
    const b = this.screenToPlane(dx, dy);
    this.pan.add(a.sub(b));
    this.limitPan();
    this.apply();
  }

  /** Advances inertia, zoom easing, reset and framing. Returns whether the view moved. */
  update(dt: number): boolean {
    let moved = false;
    if (this.reset) {
      const r = this.reset;
      r.t = Math.min(1, r.t + dt / r.ms);
      // Ease in and out over long moves, ease out over short ones.
      const e = r.ms > RESET_MS ? smooth(r.t) : 1 - (1 - r.t) ** 3;
      this.pose.yaw = r.from.yaw + (r.to.yaw - r.from.yaw) * e;
      this.pose.pitch = r.from.pitch + (r.to.pitch - r.from.pitch) * e;
      this.pose.zoom = r.from.zoom + (r.to.zoom - r.from.zoom) * e;
      this.targetZoom = this.pose.zoom;
      this.pan.copy(r.fromPan).multiplyScalar(1 - e);
      if (r.t >= 1) {
        this.reset = null;
        // Keep the yaw in one turn, so the next ease takes the short way.
        const full = Math.PI * 2;
        this.pose.yaw = ((r.to.yaw % full) + full) % full;
        this.pose.pitch = r.to.pitch;
        this.targetZoom = this.pose.zoom = r.to.zoom;
        this.pan.set(0, 0, 0);
      }
      moved = true;
    }
    if (this.coasting) {
      this.pose.yaw += this.velocity.yaw * dt;
      this.pose.pitch = clamp(this.pose.pitch + this.velocity.pitch * dt, MIN_PITCH, MAX_PITCH);
      const decay = Math.exp(-dt / COAST);
      this.velocity.yaw *= decay;
      this.velocity.pitch *= decay;
      if (Math.hypot(this.velocity.yaw, this.velocity.pitch) < 0.00002) {
        this.coasting = false;
        this.velocity.yaw = this.velocity.pitch = 0;
      }
      moved = true;
    }
    if (Math.abs(this.pose.zoom - this.targetZoom) > 1e-4) {
      const k = 1 - Math.exp(-dt / 70);
      const z = this.pose.zoom + (this.targetZoom - this.pose.zoom) * k;
      const done = Math.abs(z - this.targetZoom) < 1e-3;
      const p = this.zoomPoint ?? { x: this.width / 2, y: this.height / 2 };
      this.zoomTo(done ? this.targetZoom : z, p.x, p.y);
      if (done) this.zoomPoint = null;
      moved = true;
    }
    // Zoomed back out: the island drifts back to the middle.
    if (this.pose.zoom <= 1.001 && this.pan.lengthSq() > 1e-6 && !this.reset) {
      this.pan.multiplyScalar(Math.exp(-dt / 120));
      if (this.pan.lengthSq() < 1e-5) this.pan.set(0, 0, 0);
      moved = true;
    }
    const k = 1 - Math.exp(-dt / 90);
    for (const side of ['top', 'right', 'bottom', 'left'] as const) {
      const d = this.targetInsets[side] - this.insets[side];
      if (d === 0) continue;
      this.insets[side] = Math.abs(d) < 0.5 ? this.targetInsets[side] : this.insets[side] + d * k;
      moved = true;
    }
    if (moved) this.apply();
    return moved;
  }

  /** The point in the plane through the orbit centre, facing the camera, under a screen point. */
  private screenToPlane(sx: number, sy: number): THREE.Vector3 {
    const ndc = new THREE.Vector3((sx / this.width) * 2 - 1, -(sy / this.height) * 2 + 1, 0);
    ndc.unproject(this.camera);
    const dir = new THREE.Vector3();
    this.camera.getWorldDirection(dir);
    const target = this.centre.clone().add(this.pan);
    // Slide along the view direction onto the plane.
    const t = target.clone().sub(ndc).dot(dir);
    return ndc.addScaledVector(dir, t);
  }

  private limitPan(): void {
    const max = this.radius * 0.9;
    if (this.pan.length() > max) this.pan.setLength(max);
  }

  private apply(): void {
    const { yaw, pitch, zoom } = this.pose;
    const cam = this.camera;
    const target = this.centre.clone().add(this.pan);
    const dir = new THREE.Vector3(
      Math.sin(yaw) * Math.cos(pitch),
      Math.sin(pitch),
      Math.cos(yaw) * Math.cos(pitch),
    );
    cam.position.copy(target).addScaledVector(dir, 120);
    cam.up.set(0, 1, 0);
    cam.lookAt(target);
    cam.updateMatrixWorld(true);
    // Fit the island exactly as it is seen now: its outline on the screen axes.
    const right = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0);
    const up = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1);
    let minR = 0;
    let maxR = 0;
    let minU = 0;
    let maxU = 0;
    const d = new THREE.Vector3();
    for (const p of this.outline) {
      d.subVectors(p, this.centre);
      const r = d.dot(right);
      const u = d.dot(up);
      minR = Math.min(minR, r);
      maxR = Math.max(maxR, r);
      minU = Math.min(minU, u);
      maxU = Math.max(maxU, u);
    }
    if (this.outline.length === 0) {
      minR = minU = -this.radius;
      maxR = maxU = this.radius;
    }
    const w = this.width;
    const h = this.height;
    const aspect = w / h;
    const insets = this.insets;
    const fx = Math.max(0.35, (w - insets.left - insets.right) / w);
    const fy = Math.max(0.35, (h - insets.top - insets.bottom) / h);
    const half =
      (Math.max((maxU - minU) / (2 * fy), (maxR - minR) / (2 * fx * aspect)) * 1.1) / zoom;
    const cR = (minR + maxR) / 2;
    const cU = (minU + maxU) / 2;
    const nx = (insets.left - insets.right) / w;
    const ny = (insets.bottom - insets.top) / h;
    cam.left = cR - half * aspect * (1 + nx);
    cam.right = cR + half * aspect * (1 - nx);
    cam.top = cU + half * (1 - ny);
    cam.bottom = cU - half * (1 + ny);
    cam.updateProjectionMatrix();
    this.onChange();
  }
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

/** Smoothstep with a softer start: an ease in and out. */
function smooth(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}
