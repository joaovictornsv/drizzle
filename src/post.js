import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

// The stock bloom pass ends by drawing its glow back over the picture it was
// given, which costs a full-screen pass into the antialiased scene buffer.
// This stops one step short and hands the glow back on its own, so the last
// pass can add it while it does everything else.
class Glow extends UnrealBloomPass {
  constructor(strength, radius, threshold) {
    super(new THREE.Vector2(1, 1), strength, radius, threshold);
    for (const t of [this.renderTargetBright, ...this.renderTargetsHorizontal, ...this.renderTargetsVertical]) t.depthBuffer = false;
    this.oldClear = new THREE.Color();
  }

  // The glow of the bright parts of `input`, as a texture.
  glow(renderer, input) {
    const quad = this.fsQuad, autoClear = renderer.autoClear, alpha = renderer.getClearAlpha();
    renderer.getClearColor(this.oldClear);
    renderer.autoClear = false;
    renderer.setClearColor(this.clearColor, 0);
    const draw = (material, target) => {
      quad.material = material;
      renderer.setRenderTarget(target);
      renderer.clear();
      quad.render(renderer);
    };

    // The bright areas only.
    this.highPassUniforms.tDiffuse.value = input;
    this.highPassUniforms.luminosityThreshold.value = this.threshold;
    draw(this.materialHighPassFilter, this.renderTargetBright);

    // Blurred at five sizes, each half the one before.
    let from = this.renderTargetBright;
    for (let i = 0; i < this.nMips; i++) {
      const blur = this.separableBlurMaterials[i].uniforms;
      blur.colorTexture.value = from.texture;
      blur.direction.value = UnrealBloomPass.BlurDirectionX;
      draw(this.separableBlurMaterials[i], this.renderTargetsHorizontal[i]);
      blur.colorTexture.value = this.renderTargetsHorizontal[i].texture;
      blur.direction.value = UnrealBloomPass.BlurDirectionY;
      draw(this.separableBlurMaterials[i], this.renderTargetsVertical[i]);
      from = this.renderTargetsVertical[i];
    }

    // The five sizes added together.
    const mix = this.compositeMaterial.uniforms;
    mix.bloomStrength.value = this.strength;
    mix.bloomRadius.value = this.radius;
    mix.bloomTintColors.value = this.bloomTintColors;
    draw(this.compositeMaterial, this.renderTargetsHorizontal[0]);

    renderer.setClearColor(this.oldClear, alpha);
    renderer.autoClear = autoClear;
    return this.renderTargetsHorizontal[0].texture;
  }
}

// Scene plus glow, mapped to screen colours, seen through a lens: slight
// colour fringing, vignette, grain.
const SCREEN = {
  vertexShader: `precision highp float;
    uniform mat4 modelViewMatrix; uniform mat4 projectionMatrix;
    attribute vec3 position; attribute vec2 uv;
    varying vec2 vUv;
    void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `precision highp float;
    uniform sampler2D tScene; uniform sampler2D tGlow; uniform float uTime;
    #include <tonemapping_pars_fragment>
    #include <colorspace_pars_fragment>
    varying vec2 vUv;
    vec3 shade(vec2 uv){
      // The glow is weighted by its own alpha, as the bloom pass blended it.
      vec4 glow = texture2D(tGlow, uv);
      vec3 hdr = texture2D(tScene, uv).rgb + glow.rgb * glow.a;
      return sRGBTransferOETF(vec4(ACESFilmicToneMapping(hdr), 1.0)).rgb;
    }
    void main(){
      vec2 c = vUv - 0.5;
      float r2 = dot(c, c);
      vec2 off = c * r2 * 0.012;
      vec3 col = vec3(shade(vUv + off).r, shade(vUv).g, shade(vUv - off).b);
      col *= 1.0 - smoothstep(0.15, 0.75, r2) * 0.6;
      float n = fract(sin(dot(gl_FragCoord.xy + fract(uTime) * 61.0, vec2(12.9898, 78.233))) * 43758.5453);
      col += (n - 0.5) * 0.03;
      gl_FragColor = vec4(col, 1.0);
    }`,
};

// Everything between the 3D scene and the screen. The scene is drawn once
// into an antialiased HDR buffer; the glow comes from that; one last pass
// puts the picture on screen. Only the scene itself is multisampled.
export class Post {
  constructor(renderer) {
    this.renderer = renderer;
    // Depth is needed while drawing the scene and never read afterwards.
    this.target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4, resolveDepthBuffer: false });
    this.bloom = new Glow(0.42, 0.55, 0.85);
    this.uniforms = { tScene: { value: this.target.texture }, tGlow: { value: null }, uTime: { value: 0 }, toneMappingExposure: { value: 1 } };
    this.screen = new FullScreenQuad(new THREE.RawShaderMaterial({ ...SCREEN, uniforms: this.uniforms, depthTest: false, depthWrite: false }));
    this.size = new THREE.Vector2();
  }

  // Match the renderer's drawing buffer. Call after its size or pixel ratio changes.
  resize() {
    const s = this.renderer.getDrawingBufferSize(this.size);
    this.target.setSize(s.x, s.y);
    this.bloom.setSize(s.x, s.y);
  }

  // Build every shader the scene uses now. Left alone, each is built when its
  // object first comes into view, and the game stalls for a few frames.
  compile(scene, camera) {
    const r = this.renderer;
    r.setRenderTarget(this.target); // shaders are built for the buffer they draw into
    r.compile(scene, camera);
    r.setRenderTarget(null);
  }

  render(scene, camera, time) {
    const r = this.renderer;
    r.setRenderTarget(this.target);
    r.render(scene, camera);
    this.uniforms.tGlow.value = this.bloom.glow(r, this.target.texture);
    this.uniforms.uTime.value = time;
    this.uniforms.toneMappingExposure.value = r.toneMappingExposure;
    r.setRenderTarget(null);
    this.screen.render(r);
  }
}
