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
    uRadius: { value: 0.9 },
    uIntensity: { value: 1.05 },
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
      // Skip AO when the depth buffer is empty or unreadable (some drivers return NaN) instead of blacking out the frame
      if (!(d0 > 0.00001) || d0 > 0.99999) {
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
      // 8 taps instead of 12: visually near-identical contact shadow, noticeably lighter on mid GPUs
      for (int i = 0; i < 8; i++) {
        float fi = float(i);
        float a = fi * 2.39996323;
        float z = mix(0.16, 0.96, (fi + 0.5) / 8.0);
        float rr = sqrt(max(0.0, 1.0 - z * z));
        vec2 kxy = mat2(cr, -sr, sr, cr) * (vec2(cos(a), sin(a)) * rr);
        vec3 dir = tangent * kxy.x + bitangent * kxy.y + n * z;
        float scale = mix(0.28, 1.0, (fi + 1.0) / 8.0);
        vec3 sp = p + dir * radius * scale;
        vec4 clip = uProj * vec4(sp, 1.0);
        if (abs(clip.w) < 0.00001) continue;
        vec3 ndc = clip.xyz / clip.w;
        vec2 suv = ndc.xy * 0.5 + 0.5;
        if (suv.x < 0.0 || suv.x > 1.0 || suv.y < 0.0 || suv.y > 1.0) continue;
        vec3 scenePos = getViewPos(suv);
        float rangeCheck = smoothstep(0.0, 1.0, radius / (abs(p.z - scenePos.z) + 0.0001));
        occlusion += (sp.z > scenePos.z + 0.035 * radius ? 1.0 : 0.0) * rangeCheck;
      }
      float ao = 1.0 - (occlusion / 8.0) * uIntensity;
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
    uVignette: { value: 0.93 },
    uSaturation: { value: 1.03 },
    uContrast: { value: 1.03 },
    uGain: { value: 1 },
    uShadowTint: { value: new THREE.Vector3(0.975, 0.995, 1.025) },
    uHighlightTint: { value: new THREE.Vector3(1.022, 1.005, 0.972) },
    uGrain: { value: 0.004 },
    uBlur: { value: 0 },
    uBoost: { value: 0 },
    uRain: { value: 0 },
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
    uniform float uGain;
    uniform vec3 uShadowTint;
    uniform vec3 uHighlightTint;
    uniform float uGrain;
    uniform float uBlur;
    uniform float uBoost;
    uniform float uRain;
    varying vec2 vUv;

    float hash(vec2 p) {
      return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
    }
    void main() {
      vec2 d = vUv - 0.5;
      float r2 = dot(d, d);
      // faint lens chromatic separation toward the frame edges
      vec2 ca = d * r2 * 0.0014;
      vec3 c;
      if (uBlur > 0.001 && r2 > 0.015) {
        // speed-driven radial motion blur concentrated toward the frame edges
        vec3 acc = vec3(0.0);
        float wsum = 0.0;
        for (int i = 0; i < 6; i++) {
          float t = float(i) / 5.0;
          // Offsets are applied around the screen centre — without the +0.5 the samples land in the
          // bottom-left quadrant and smear the whole frame (the old radial-blur glitch).
          vec2 off = 0.5 + d * (1.0 - t * uBlur * 0.055 * (r2 * 4.0));
          acc += texture2D(tDiffuse, off).rgb * (1.0 - t * 0.25);
          wsum += 1.0 - t * 0.25;
        }
        c = acc / wsum;
      } else {
        c.r = texture2D(tDiffuse, vUv + ca).r;
        c.g = texture2D(tDiffuse, vUv).g;
        c.b = texture2D(tDiffuse, vUv - ca).b;
      }

      // display brightness trim — a plain gain in display space keeps mid-tones neutral
      c *= uGain;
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

      // Nitro: subtle cool rush streaks hugging the outer edges of the frame.
      if (uBoost > 0.001) {
        float edge = smoothstep(0.42, 0.82, length(d * vec2(1.0, 0.9)));
        float ang = atan(d.y, d.x);
        float rays = 0.5 + 0.5 * sin(ang * 46.0 + sin(ang * 13.0 + uTime * 9.0) * 2.0);
        float streakNoise = hash(vec2(floor(ang * 90.0), 3.7));
        float raysMask = smoothstep(0.45, 0.9, rays * 0.55 + streakNoise * 0.45);
        c += vec3(0.28, 0.6, 1.0) * uBoost * edge * (0.015 + raysMask * 0.05);
      }

      // Rain: faint water droplets drifting down the lens, concentrated toward the screen edges.
      if (uRain > 0.001) {
        float edgeR = smoothstep(0.1, 0.6, length(d));
        vec2 duv = vec2(vUv.x * 18.0, vUv.y * 9.0 + uTime * 1.15);
        vec2 cell = floor(duv);
        vec2 f = fract(duv) - 0.5;
        float h = hash(cell);
        float drop = smoothstep(0.28, 0.04, length(f * vec2(1.0, 0.9)));
        float slide = smoothstep(0.84, 0.94, h);
        c += vec3(0.78, 0.88, 1.0) * drop * slide * edgeR * uRain * 0.12;
        float streak = hash(vec2(floor(vUv.x * 190.0), floor(vUv.y * 6.0 + uTime * 9.0)));
        c += vec3(0.72, 0.82, 1.0) * smoothstep(0.995, 1.0, streak) * edgeR * uRain * 0.045;
      }

      float grain = hash(gl_FragCoord.xy + fract(uTime) * 97.0) - 0.5;
      c += grain * uGrain * (0.35 + 0.65 * (1.0 - clamp(l2 * 3.0, 0.0, 1.0)));
      gl_FragColor = vec4(max(c, vec3(0.0)), 1.0);
    }
  `,
}

/** True when WebGL is being emulated on the CPU (headless browsers, VMs without a GPU). */
export function detectSoftwareRenderer(renderer: THREE.WebGLRenderer): boolean {
  try {
    const gl = renderer.getContext()
    const ext = gl.getExtension('WEBGL_debug_renderer_info')
    const name = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : ''
    return /swiftshader|llvmpipe|softpipe|software|basic render|swangle|microsoft basic/i.test(name)
  } catch {
    return false
  }
}

export class PostFX {
  readonly composer: EffectComposer
  private renderer: THREE.WebGLRenderer
  private ssaoPass: ShaderPass
  private gradePass: ShaderPass
  private bloomPass: UnrealBloomPass
  private smaaPass: SMAAPass
  private high: boolean
  /** Software rasterisers (SwiftShader, llvmpipe) cannot run the AO/bloom/SMAA chain reliably. */
  readonly softwareGL: boolean
  private width = 1
  private height = 1
  private bloomBase: number
  private bloomScale = 1

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, high: boolean) {
    this.renderer = renderer
    this.softwareGL = detectSoftwareRenderer(renderer)
    if (this.softwareGL) high = false
    this.high = high
    const size = renderer.getDrawingBufferSize(new THREE.Vector2())
    this.width = Math.max(1, size.x)
    this.height = Math.max(1, size.y)

    const depthTexture = new THREE.DepthTexture(this.width, this.height)
    depthTexture.type = THREE.UnsignedIntType
    // Multisampled HDR targets share a resolved depth texture that some drivers read back as
    // garbage (flickering black AO patches), so edge smoothing stays on SMAA which is stable everywhere.
    const samples = 0
    const rt = new THREE.WebGLRenderTarget(this.width, this.height, {
      type: THREE.HalfFloatType,
      depthBuffer: true,
      depthTexture,
      stencilBuffer: false,
      samples,
    })

    const composer = new EffectComposer(renderer, rt)
    composer.addPass(new RenderPass(scene, camera))

    const ssao = new ShaderPass(SSAO_SHADER)
    ssao.uniforms.tDepth.value = depthTexture
    ssao.enabled = high
    composer.addPass(ssao)
    this.ssaoPass = ssao

    // High threshold so only true HDR peaks (sun glints, brake lights) glow — the sunlit sky and
    // bright paint stay clean instead of washing the whole frame out in haze
    this.bloomBase = high ? 0.018 : 0.01
    const bloom = new UnrealBloomPass(new THREE.Vector2(this.width, this.height), this.bloomBase, 0.2, 15)
    bloom.enabled = high
    composer.addPass(bloom)
    this.bloomPass = bloom

    const grade = new ShaderPass(GRADE_SHADER)
    composer.addPass(grade)
    this.gradePass = grade

    const smaa = new SMAAPass()
    smaa.enabled = high
    composer.addPass(smaa)
    this.smaaPass = smaa
    composer.addPass(new OutputPass())
    this.composer = composer
  }

  setOptions(opts: { ambientOcclusion: boolean; bloom: boolean; antiAliasing: boolean }) {
    this.ssaoPass.enabled = opts.ambientOcclusion && !this.softwareGL
    this.bloomPass.enabled = opts.bloom && !this.softwareGL
    this.smaaPass.enabled = opts.antiAliasing && !this.softwareGL
  }

  setMotionBlur(amount: number) {
    this.gradePass.uniforms.uBlur.value = Math.max(0, Math.min(1.2, amount))
  }

  setBoost(amount: number) {
    this.gradePass.uniforms.uBoost.value = Math.max(0, Math.min(1, amount))
  }

  setRain(amount: number) {
    this.gradePass.uniforms.uRain.value = Math.max(0, Math.min(1, amount))
  }

  setBrightness(gain: number) {
    this.gradePass.uniforms.uGain.value = Math.max(0.5, Math.min(1.6, gain))
  }

  setBloomScale(scale: number) {
    this.bloomScale = Math.max(0, Math.min(2, scale))
    this.bloomPass.strength = this.bloomBase * this.bloomScale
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
    this.ssaoPass.enabled = high && !this.softwareGL
    this.bloomBase = high ? 0.055 : 0.03
    this.bloomPass.strength = this.bloomBase * this.bloomScale
  }

  render(dt: number, camera: THREE.PerspectiveCamera) {
    const u = this.ssaoPass.uniforms
    // The composer ping-pongs between two HDR targets, so point AO at the depth of the buffer
    // RenderPass just drew the scene into — sampling any other depth is stale (or a feedback loop).
    const sceneDepth = this.composer.readBuffer.depthTexture
    if (sceneDepth) u.tDepth.value = sceneDepth
    u.cameraNear.value = camera.near
    u.cameraFar.value = camera.far
    u.uProj.value.copy(camera.projectionMatrix)
    u.uInvProj.value.copy(camera.projectionMatrixInverse)
    u.uTime.value += dt
    this.gradePass.uniforms.uTime.value += dt
    this.composer.render(dt)
    void this.renderer
    void this.high
  }
}
