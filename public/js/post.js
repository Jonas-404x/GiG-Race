/*
 * GiG-Race – Nachbearbeitung: zeichnet 1–n Ansichten in ein HDR-Bild mit Kantenglättung, dazu weicher Lichtschein
 * und Farbstimmung. Aufbau aus GiG-Drift übernommen (gfx.js). Auf schwachen Rechnern wird direkt gezeichnet.
 */
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { Pass } from 'three/addons/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

class ViewsPass extends Pass {
  constructor(post) { super(); this.post = post; this.needsSwap = false; }
  render(r, write, read) { this.post.draw(read); }
}

/** Halbe Auflösung; der Schein wird erst im letzten Schritt addiert, das spart ein zweites Auflösen der Kantenglättung */
class SoftBloom extends UnrealBloomPass {
  constructor(...a) {
    super(...a);
    const m = this.materialHighPassFilter;
    m.fragmentShader = m.fragmentShader.replace('texture2D( tDiffuse, vUv );', 'min( texture2D( tDiffuse, vUv ), vec4( 6. ) );');
    const quad = this._fsQuad, draw = quad.render.bind(quad);
    quad.render = (r) => { if (quad.material !== this.blendMaterial) draw(r); };
  }
  get glow() { return this.renderTargetsHorizontal[0].texture; }
  setSize(w, h) { super.setSize(Math.ceil(w / 2), Math.ceil(h / 2)); }
}

export class Post {
  constructor(renderer) { this.r = renderer; this.views = []; this.composer = null; this.key = ''; }

  build(samples) {
    this.composer?.passes.forEach(p => p.dispose?.()); this.composer?.dispose();
    this.composer = new EffectComposer(this.r, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples }));
    this.composer.addPass(new ViewsPass(this));
    const bloom = this.bloom = new SoftBloom(new THREE.Vector2(4, 4), 0.28, 0.5, 1.6);
    this.composer.addPass(bloom);
    const out = this.out = new OutputPass();
    out.uniforms.tBloom = { get value() { return bloom.glow; } };
    out.uniforms.uEdge = { value: 0.35 };
    out.uniforms.uGlow = { value: 1 };
    const fs = out.material.fragmentShader
      .replace('varying vec2 vUv;', 'uniform sampler2D tBloom; uniform float uEdge, uGlow;\n varying vec2 vUv;')
      .replace('texture2D( tDiffuse, vUv );', 'texture2D( tDiffuse, vUv ) + vec4( texture2D( tBloom, vUv ).rgb * uGlow, 0. );');
    // Farbstimmung: etwas mehr Kontrast und Farbe, warme Lichter, kühle Schatten, dunklere Ecken, Rauschen gegen Streifen
    out.material.fragmentShader = fs.slice(0, fs.lastIndexOf('}')) + `
      vec3 g = gl_FragColor.rgb;
      float y = dot( g, vec3( .2126, .7152, .0722 ) );
      g = mix( vec3( y ), g, 1.05 );
      g = mix( g, g * g * ( 3. - 2. * g ), .14 );
      g += vec3( .018, .004, -.016 ) * ( y - .38 );
      vec2 e = vUv - .5;
      g *= 1. - uEdge * smoothstep( .12, .6, dot( e, e ) );
      g += ( fract( sin( dot( gl_FragCoord.xy, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ) - .5 ) / 255.;
      gl_FragColor.rgb = clamp( g, 0., 1. );
    }`;
    this.composer.addPass(out);
  }

  /** views: [{ scene, camera, rect: {x, y, w, h} in CSS-Pixeln (y von oben), before() }] */
  render(views, W, H, { on = true, samples = 4, bloom = 1 } = {}) {
    this.views = views; this.H = H;
    if (!on) { this.draw(null); return; }
    const pr = this.r.getPixelRatio(), key = `${W}x${H}@${pr}`;
    if (!this.composer || this.samples !== samples) { this.samples = samples; this.build(samples); this.key = ''; }
    if (this.key !== key) { this.key = key; this.composer.setPixelRatio(pr); this.composer.setSize(W, H); }
    this.bloom.enabled = bloom > 0; this.bloom.strength = 0.28 * bloom;
    this.out.uniforms.uGlow.value = bloom > 0 ? 1 : 0;
    this.out.uniforms.uEdge.value = views.length > 1 ? 0 : 0.35;
    this.r.setScissorTest(false); this.r.setViewport(0, 0, W, H);
    this.composer.render();
  }

  draw(target) {
    const r = this.r, many = this.views.length > 1, k = target ? r.getPixelRatio() : 1;
    r.setRenderTarget(target);
    for (const v of this.views) {
      const c = v.rect, box = [c.x * k, (this.H - c.y - c.h) * k, c.w * k, c.h * k].map(Math.round);
      if (target) { target.viewport.set(...box); target.scissor.set(...box); target.scissorTest = many; r.setRenderTarget(target); }
      else { r.setViewport(...box); r.setScissor(...box); r.setScissorTest(many); }
      v.before?.();
      r.render(v.scene, v.camera);
    }
    if (target) { target.scissorTest = false; target.viewport.set(0, 0, target.width, target.height); target.scissor.set(0, 0, target.width, target.height); }
    else r.setScissorTest(false);
  }
}
