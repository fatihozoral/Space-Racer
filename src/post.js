import * as THREE from 'three/webgpu';
import { pass, uniform, screenUV, vec2, vec3, vec4, smoothstep, distance, mix } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';

export class PostFX {
  constructor(renderer, scene, camera) {
    this.pipeline = new THREE.RenderPipeline(renderer);   // replaces renderer.render in the loop
    // pass 1: the scene into a texture (linear, HDR: values above 1 are kept)
    const colour = pass(scene, camera).getTextureNode('output');
    // bloom passes: pixels brighter than 1.0 (HDR only) are blurred (downsample / blur / upsample) and returned as glow
    const glow = bloom(colour, 0.7, 0.4, 1.0);

    this.hitFlash = uniform(0);                 // 1 right after a hit, fades to 0
    this.bloomOn = uniform(1);                  // uniforms: changed from JavaScript without a recompile
    // final full-screen pass: scene + glow, then red towards the screen edges while hitFlash > 0
    const lit = colour.rgb.add(glow.rgb.mul(this.bloomOn));
    const edge = smoothstep(0.25, 0.75, distance(screenUV, vec2(0.5, 0.5))).mul(this.hitFlash);
    const final = mix(lit, vec3(1, 0.05, 0.05), edge);
    this.pipeline.outputNode = vec4(final, 1);
  }

  flash() { this.hitFlash.value = 1; }

  update(dt) { this.hitFlash.value = Math.max(0, this.hitFlash.value - dt / 0.5); }   // gone in ~0.5 s

  toggleBloom() { this.bloomOn.value = this.bloomOn.value ? 0 : 1; }

  render() { this.pipeline.render(); }          // scene pass + bloom passes + final pass
}
