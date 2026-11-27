import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CameraRig, DEFAULT_POSE, MAX_PITCH, MAX_ZOOM, MIN_PITCH, MIN_ZOOM } from './camera.ts';

function rig(): CameraRig {
  const r = new CameraRig();
  r.setViewport(1440, 900);
  const outline: THREE.Vector3[] = [];
  for (const x of [-4, 4])
    for (const z of [-4, 4]) for (const y of [-1, 1]) outline.push(new THREE.Vector3(x, y, z));
  r.frame(new THREE.Vector3(0, 0, 0), 5.7, outline);
  r.setInsets({ top: 0, right: 0, bottom: 0, left: 0 }, true);
  return r;
}

/** Runs the rig until it settles, at 60 frames per second; returns the time it took. */
function settle(r: CameraRig, limit = 5000): number {
  let t = 0;
  while (!r.settled && t < limit) {
    r.update(16);
    t += 16;
  }
  return t;
}

describe('camera rig', () => {
  it('keeps tilt and zoom within their limits', () => {
    const r = rig();
    r.set({ pitch: 10, zoom: 100 });
    expect(r.current.pitch).toBe(MAX_PITCH);
    expect(r.current.zoom).toBe(MAX_ZOOM);
    r.set({ pitch: -10, zoom: 0 });
    expect(r.current.pitch).toBe(MIN_PITCH);
    expect(r.current.zoom).toBe(MIN_ZOOM);
    r.drag(0, 10_000, 16);
    expect(r.current.pitch).toBe(MAX_PITCH);
  });

  it('coasts after a quick drag, then comes to rest', () => {
    const r = rig();
    for (let i = 0; i < 5; i++) r.drag(-30, 0, 16);
    const released = r.current.yaw;
    r.release(10);
    expect(r.settled).toBe(false);
    const took = settle(r);
    expect(took).toBeLessThan(3000);
    expect(r.current.yaw).toBeGreaterThan(released);
  });

  it('does not coast after a slow release', () => {
    const r = rig();
    r.drag(-30, 0, 16);
    r.release(400);
    expect(r.settled).toBe(true);
  });

  it('zooms towards the pointer and keeps the pan within the island', () => {
    const r = rig();
    r.zoomAt(3, 1300, 100, false);
    expect(r.current.zoom).toBeCloseTo(3, 5);
    for (let i = 0; i < 50; i++) r.panBy(400, 400);
    // The point the camera looks at never leaves the island's radius.
    const dir = new THREE.Vector3();
    r.camera.getWorldDirection(dir);
    const look = r.camera.position.clone().addScaledVector(dir, 120);
    expect(look.length()).toBeLessThanOrEqual(5.7 * 0.9 + 1e-6);
  });

  it('eases back to the default view on reset, and only then is settled', () => {
    const r = rig();
    r.set({ yaw: 5, pitch: 0.7, zoom: 2.5 });
    r.panBy(120, -80);
    r.resetView(true);
    expect(r.settled).toBe(false);
    const took = settle(r);
    expect(took).toBeGreaterThan(300);
    expect(took).toBeLessThan(1000);
    const pose = r.current;
    expect(pose.yaw).toBeCloseTo(DEFAULT_POSE.yaw, 6);
    expect(pose.pitch).toBeCloseTo(DEFAULT_POSE.pitch, 6);
    expect(pose.zoom).toBeCloseTo(DEFAULT_POSE.zoom, 6);
  });

  it('drifts back to the middle when zoomed out, and is not settled until then', () => {
    const r = rig();
    r.zoomAt(2, 1200, 200, false);
    r.panBy(200, 0);
    r.set({ zoom: 1 });
    // set() at 1x clears the pan at once.
    expect(r.settled).toBe(true);
    r.zoomAt(2, 1200, 200, false);
    r.zoomAt(0.5, 720, 450, true);
    expect(r.settled).toBe(false);
    settle(r);
    expect(r.settled).toBe(true);
  });
});
