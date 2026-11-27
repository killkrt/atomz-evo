/**
 * A soft vignette: the corners of the view sink a little into a cool shade, so
 * the eye settles on the island in the middle. It is a screen-filling quad
 * drawn last and multiplied onto the frame, so it works the same with the HDR
 * pipeline and without it (low tier). With the HDR pipeline it multiplies
 * linear light; drawn straight to the screen it multiplies encoded values, so
 * its factor is encoded to match.
 */

import * as THREE from 'three';

/** Linear multiplier in the far corners; the middle of the view is untouched. */
const CORNER = new THREE.Color(0.55, 0.61, 0.66);

export class Vignette {
  readonly mesh: THREE.Mesh;
  private readonly material: THREE.ShaderMaterial;

  constructor() {
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uCorner: { value: CORNER.clone() },
        uEncode: { value: 1 },
      },
      vertexShader: /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`,
      fragmentShader: /* glsl */ `
uniform vec3 uCorner;
uniform float uEncode;
varying vec2 vUv;
void main() {
  // 0 in the middle, 1 in the corners: an ellipse the shape of the view.
  float d = length(vUv * 2.0 - 1.0) * 0.7071;
  float v = smoothstep(0.38, 1.05, d);
  vec3 k = mix(vec3(1.0), uCorner, v);
  gl_FragColor = vec4(pow(k, vec3(uEncode)), 1.0);
}
`,
      depthTest: false,
      depthWrite: false,
      transparent: true,
      toneMapped: false,
      // Destination times the factor.
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.ZeroFactor,
      blendDst: THREE.SrcColorFactor,
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 10_000;
  }

  /** `linear`: drawn into the HDR pipeline (true) or straight to the screen (false). */
  configure(linear: boolean): void {
    (this.material.uniforms.uEncode as THREE.IUniform).value = linear ? 1 : 1 / 2.2;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
