/**
 * Debris of a pulverized block: chunky bevelled stones that break off, tumble
 * and fall into the clouds. Instanced, lit like the world, moved on the
 * animation clock.
 */

import * as THREE from 'three';

interface Chunk {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  wx: number;
  wy: number;
  wz: number;
  size: number;
  age: number;
  life: number;
  delay: number;
  colour: THREE.Color;
}

export class Debris {
  readonly mesh: THREE.InstancedMesh;
  private readonly chunks: Chunk[] = [];
  private readonly capacity: number;

  constructor(capacity: number) {
    this.capacity = capacity;
    const g = new THREE.BoxGeometry(1, 1, 1, 1, 1, 1);
    // Bake a little shading into the faces so the chunks read as stone, not plastic.
    const colours: number[] = [];
    const normal = g.getAttribute('normal');
    for (let i = 0; i < normal.count; i++) {
      const ny = normal.getY(i);
      const k = ny > 0.5 ? 1 : ny < -0.5 ? 0.62 : 0.84;
      colours.push(k, k, k);
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
    this.mesh = new THREE.InstancedMesh(
      g,
      new THREE.MeshLambertMaterial({ vertexColors: true }),
      capacity,
    );
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.mesh.count = 0;
    this.mesh.setColorAt(0, new THREE.Color());
  }

  get active(): number {
    return this.chunks.length;
  }

  /**
   * Breaks a block of the given top and bottom at (x, z) into chunks, coloured
   * from `top` (the upper ones) and `side`. `rand` gives numbers in [0, 1).
   */
  shatter(
    x: number,
    z: number,
    topY: number,
    bottomY: number,
    top: THREE.Color,
    side: readonly THREE.Color[],
    rand: () => number,
    count: number,
  ): void {
    for (let i = 0; i < count && this.chunks.length < this.capacity; i++) {
      const h = rand();
      const upper = i < Math.ceil(count * 0.3);
      const y = upper ? topY + 0.05 : bottomY + (topY - bottomY) * (0.45 + 0.5 * h);
      const a = rand() * Math.PI * 2;
      const out = 0.9 + rand() * 1.4;
      this.chunks.push({
        x: x + (rand() - 0.5) * 0.7,
        y,
        z: z + (rand() - 0.5) * 0.7,
        vx: Math.cos(a) * out,
        vy: (upper ? 2.8 : 1.4) + rand() * 1.4,
        vz: Math.sin(a) * out,
        rx: rand() * 6,
        ry: rand() * 6,
        rz: rand() * 6,
        wx: (rand() - 0.5) * 9,
        wy: (rand() - 0.5) * 9,
        wz: (rand() - 0.5) * 9,
        size: 0.24 + rand() * 0.2,
        age: 0,
        life: 1.5 + rand() * 0.5,
        delay: upper ? 0 : rand() * 0.12,
        colour: (upper ? top : (side[i % side.length] as THREE.Color)).clone(),
      });
    }
  }

  clear(): void {
    this.chunks.length = 0;
    this.mesh.count = 0;
  }

  update(dt: number): void {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const p = new THREE.Vector3();
    const s = new THREE.Vector3();
    let n = 0;
    let w = 0;
    for (const c of this.chunks) {
      if (c.delay > 0) {
        c.delay -= dt;
        this.chunks[w++] = c;
        continue;
      }
      c.age += dt;
      if (c.age >= c.life) continue;
      this.chunks[w++] = c;
      c.vy -= 7 * dt;
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.z += c.vz * dt;
      c.rx += c.wx * dt;
      c.ry += c.wy * dt;
      c.rz += c.wz * dt;
      // They shrink away as they sink into the clouds.
      const k = c.size * Math.min(1, (c.life - c.age) / 0.5);
      m.compose(p.set(c.x, c.y, c.z), q.setFromEuler(e.set(c.rx, c.ry, c.rz)), s.set(k, k, k));
      this.mesh.setMatrixAt(n, m);
      this.mesh.setColorAt(n, c.colour);
      n++;
    }
    this.chunks.length = w;
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
