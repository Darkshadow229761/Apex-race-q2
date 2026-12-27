import * as THREE from 'three'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'

const SSAO_SHADER = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    tDepth: { value: null as THREE.Texture | null },
    cameraNear: { value: 0.1 },
    cameraFar: { value: 6000 },
    uProj: { value: new THREE.Matrix4() },
    uInvProj: { value: new THREE.Matrix4() },
    uTexel: { value: new THREE.Vector2(1 / 1280, 1 / 720) },
    uRadius: { value: 0.8 },
    uIntensity: { value: 0.72 },
    uTime: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    #include <packing>
    uniform sampler2D tDiffuse;
    uniform sampler2D tDepth;
    uniform float cameraNear;
    uniform float cameraFar;
    uniform mat4 uProj;
    uniform mat4 uInvProj;
    uniform vec2 uTexel;
    uniform float uRadius;
    uniform float uIntensity;
    uniform float uTime;
    varying vec2 vUv;

    float hash12(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }
    vec3 getViewPos(vec2 uv) {
      float d = texture2D(tDepth, uv).x;
      vec4 clip = vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
      vec4 v = uInvProj * clip;
      return v.xyz / v.w;
    }
    void main() {
      vec3 color = texture2D(tDiffuse, vUv).rgb;
      float d0 = texture2D(tDepth, vUv).x;
      if (d0 > 0.99999) {
        gl_FragColor = vec4(color, 1.0);
        return;
      }
      vec3 p = getViewPos(vUv);
      vec3 pr = getViewPos(vUv + vec2(uTexel.x, 0.0));
      vec3 pl = getViewPos(vUv - vec2(uTexel.x, 0.0));
      vec3 pu = getViewPos(vUv + vec2(0.0, uTexel.y));
      vec3 pd = getViewPos(vUv - vec2(0.0, uTexel.y));
      vec3 dx = abs(pr.z - p.z) < abs(p.z - pl.z) ? pr - p : p - pl;
      vec3 dy = abs(pu.z - p.z) < abs(p.z - pd.z) ? pu - p : p - pd;
      vec3 n = normalize(cross(dx, dy));
      if (dot(n, -normalize(p)) < 0.0) n = -n;

      float viewDist = -p.z;
      float noise = hash12(gl_FragCoord.xy + vec2(uTime * 13.0, uTime * 7.0));
      float rot = noise * 6.2831853;
      float cr = cos(rot);
      float sr = sin(rot);
      vec3 rv = normalize(vec3(cr, sr, 0.0));
      vec3 tangent = normalize(rv - n * dot(rv, n));
      vec3 bitangent = cross(n, tangent);

      float radius = uRadius * (1.0 + clamp(viewDist / 35.0, 0.0, 1.6));
      float occlusion = 0.0;
      for (int i = 0; i < 12; i++) {
        float fi = float(i);
        float a = fi * 2.39996323;
        float z = mix(0.16, 0.96, (fi + 0.5) / 12.0);
        float rr = sqrt(max(0.0, 1.0 - z * z));
        vec2 kxy = mat2(cr, -sr, sr, cr) * (vec2(cos(a), sin(a)) * rr);
        vec3 dir = tangent * kxy.x + bitangent * kxy.y + n * z;
        float scale = mix(0.28, 1.0, (fi + 1.0) / 12.0);
        vec3 sp = p + dir * radius * scale;
        vec4 clip = uProj * vec4(sp, 1.0);
        vec3 ndc = clip.xyz / clip.w;
        vec2 suv = ndc.xy * 0.5 + 0.5;
        if (suv.x < 0.0 || suv.x > 1.0 || suv.y < 0.0 || suv.y > 1.0) continue;
        vec3 scenePos = getViewPos(suv);
        float rangeCheck = smoothstep(0.0, 1.0, radius / (abs(p.z - scenePos.z) + 0.0001));
        occlusion += (sp.z > scenePos.z + 0.035 * radius ? 1.0 : 0.0) * rangeCheck;
      }
      float ao = 1.0 - (occlusion / 12.0) * uIntensity;
      ao = pow(clamp(ao, 0.0, 1.0), 1.35);
      ao = mix(1.0, ao, clamp(1.5 - viewDist / 75.0, 0.0, 1.0));
      gl_FragColor = vec4(color * ao, 1.0);
    }
  `,
}

const GRADE_SHADER = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uVignette: { value: 0.9 },
    uSaturation: { value: 1.1 },
    uContrast: { value: 1.02 },
    uShadowTint: { value: new THREE.Vector3(0.955, 0.99, 1.05) },
    uHighlightTint: { value: new THREE.Vector3(1.045, 1.0, 0.94) },
    uGrain: { value: 0.006 },
    uBoost: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uVignette;
    uniform float uSaturation;
    uniform float uContrast;
    uniform vec3 uShadowTint;
    uniform vec3 uHighlightTint;
    uniform float uGrain;
    uniform float uBoost;
    varying vec2 vUv;

    float hash(vec2 p) {
      return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
    }
    void main() {
      vec2 d = vUv - 0.5;
      float r2 = dot(d, d);
      // faint lens chromatic separation toward the frame edges
      vec2 ca = d * r2 * (0.0032 + uBoost * 0.014);
      vec3 c;
      c.r = texture2D(tDiffuse, vUv + ca).r;
      c.g = texture2D(tDiffuse, vUv).g;
      c.b = texture2D(tDiffuse, vUv - ca).b;

      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      float toneMix = smoothstep(0.015, 0.75, l);
      c *= mix(uShadowTint, uHighlightTint, toneMix);
      // gentle S-curve in linear space around perceptual mid-grey
      vec3 curved = pow(max(c, vec3(0.0)) / 0.18, vec3(uContrast)) * 0.18;
      c = mix(c, curved, 0.65);
      float l2 = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(l2), c, uSaturation);

      float vig = smoothstep(1.08, 0.28, length(d * vec2(1.0, 0.86)) * 1.32);
      c *= mix(uVignette, 1.0, vig);

      // Nitro rush: radial light streaks fanning in from the edges, tinted violet-cyan.
      // Angular terms use integer multipliers so the pattern wraps seamlessly at atan()'s seam.
      if (uBoost > 0.002) {
        float ang = atan(d.y, d.x);
        float band = max(sin(ang * 42.0 + sin(ang * 5.0) * 1.6), 0.0);
        float streak = pow(band, 28.0);
        float travel = fract(ang * 0.159155 * 3.0 + uTime * 0.85 + r2 * 4.0);
        streak *= 0.25 + 0.75 * smoothstep(0.08, 0.82, travel);
        float reach = smoothstep(0.22, 0.7, length(d));
        c += vec3(0.46, 0.66, 1.0) * streak * reach * uBoost * 0.5;
        c += vec3(0.42, 0.18, 0.72) * reach * reach * uBoost * 0.16;
      }

      float grain = hash(gl_FragCoord.xy + fract(uTime) * 97.0) - 0.5;
      c += grain * uGrain * (0.35 + 0.65 * (1.0 - clamp(l2 * 3.0, 0.0, 1.0)));
      gl_FragColor = vec4(max(c, vec3(0.0)), 1.0);
    }
  `,
}

export class PostFX {
  readonly composer: EffectComposer
  private renderer: THREE.WebGLRenderer
  private ssaoPass: ShaderPass
  private gradePass: ShaderPass
  private bloomPass: UnrealBloomPass
  private high: boolean
  private boost = 0
  private width = 1
  private height = 1

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, high: boolean) {
    this.renderer = renderer
    this.high = high
    const size = renderer.getDrawingBufferSize(new THREE.Vector2())
    this.width = Math.max(1, size.x)
    this.height = Math.max(1, size.y)

    const depthTexture = new THREE.DepthTexture(this.width, this.height)
    depthTexture.type = THREE.UnsignedIntType
    const rt = new THREE.WebGLRenderTarget(this.width, this.height, {
      type: THREE.HalfFloatType,
      depthBuffer: true,
      depthTexture,
      stencilBuffer: false,
    })

    const composer = new EffectComposer(renderer, rt)
    composer.addPass(new RenderPass(scene, camera))

    const ssao = new ShaderPass(SSAO_SHADER)
    // RenderPass draws into the composer's current read buffer, which can alternate between
    // its two targets. The depth texture is therefore bound in render().
    ssao.uniforms.tDepth.value = composer.readBuffer.depthTexture
    ssao.enabled = high
    composer.addPass(ssao)
    this.ssaoPass = ssao

    const bloom = new UnrealBloomPass(new THREE.Vector2(this.width, this.height), high ? 0.12 : 0.08, 0.55, 0.82)
    // Cap HDR energy in the high-pass stage. The sky shader and clearcoat highlights can be many
    // times brighter than mid-grey; soft-compressing them keeps bloom cinematic instead of blowing out.
    bloom.materialHighPassFilter.fragmentShader = /* glsl */ `
      uniform sampler2D tDiffuse;
      uniform float luminosityThreshold;
      uniform float smoothWidth;
      varying vec2 vUv;
      void main() {
        vec3 c = max(texture2D(tDiffuse, vUv).rgb, vec3(0.0));
        float peak = max(c.r, max(c.g, c.b));
        float compressed = 1.0 - exp(-peak * 0.9);
        c *= compressed / max(peak, 0.0001);
        float v = dot(c, vec3(0.2126, 0.7152, 0.0722));
        float alpha = smoothstep(luminosityThreshold, luminosityThreshold + smoothWidth, v);
        gl_FragColor = vec4(c * alpha, 1.0);
      }
    `
    bloom.materialHighPassFilter.needsUpdate = true
    composer.addPass(bloom)
    this.bloomPass = bloom

    const grade = new ShaderPass(GRADE_SHADER)
    composer.addPass(grade)
    this.gradePass = grade

    composer.addPass(new SMAAPass())
    composer.addPass(new OutputPass())
    this.composer = composer
  }

  setSize(width: number, height: number, pixelRatio: number) {
    const w = Math.max(2, Math.floor(width * pixelRatio))
    const h = Math.max(2, Math.floor(height * pixelRatio))
    this.width = w
    this.height = h
    this.composer.setPixelRatio(pixelRatio)
    this.composer.setSize(width, height)
    this.ssaoPass.uniforms.uTexel.value.set(1 / w, 1 / h)
    this.bloomPass.resolution.set(w, h)
  }

  setHigh(high: boolean) {
    this.high = high
    this.ssaoPass.enabled = high
    this.bloomPass.strength = this.bloomStrength()
  }

  /** 0..1 nitro intensity: drives radial speed streaks, chromatic split and extra bloom. */
  setBoost(boost: number) {
    this.boost = boost
  }

  private bloomStrength() {
    return (this.high ? 0.12 : 0.08) + this.boost * 0.5
  }

  render(dt: number, camera: THREE.PerspectiveCamera) {
    this.gradePass.uniforms.uBoost.value = this.boost
    this.bloomPass.strength = this.bloomStrength()
    const u = this.ssaoPass.uniforms
    u.tDepth.value = this.composer.readBuffer.depthTexture
    u.cameraNear.value = camera.near
    u.cameraFar.value = camera.far
    u.uProj.value.copy(camera.projectionMatrix)
    u.uInvProj.value.copy(camera.projectionMatrixInverse)
    this.gradePass.uniforms.uTime.value += dt
    this.composer.render(dt)
    void this.renderer
    void this.high
  }
}
