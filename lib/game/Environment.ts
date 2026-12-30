import * as THREE from 'three'
import { Sky } from 'three/examples/jsm/objects/Sky.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { BOARD_VARIANTS, makeBoardTexture, makeConcreteTexture, makeCrowdTexture, makeGrassTexture, makeWaterNormalTexture } from './textures'
import { DRIVERS, ROAD_HALF, clamp, lerp, makeRng, smoothstep } from './config'
import type { Track } from './Track'
import { BeamBuilder, type TrackSceneryHandles } from './TrackScenery'
import { RainSystem } from './Rain'
import { SpectatorCrowd, type GrandstandInfo } from './Spectators'

/* ------------------------------------------------------------------ */
/* Noise helpers                                                       */
/* ------------------------------------------------------------------ */

function ihash(ix: number, iz: number, seed = 0) {
  let h = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(seed, 144665)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  h ^= h >>> 16
  return (h >>> 0) / 4294967295
}

function vnoise2(x: number, z: number, seed = 0) {
  const ix = Math.floor(x)
  const iz = Math.floor(z)
  const fx = x - ix
  const fz = z - iz
  const ux = fx * fx * (3 - 2 * fx)
  const uz = fz * fz * (3 - 2 * fz)
  const a = ihash(ix, iz, seed)
  const b = ihash(ix + 1, iz, seed)
  const c = ihash(ix, iz + 1, seed)
  const d = ihash(ix + 1, iz + 1, seed)
  return lerp(lerp(a, b, ux), lerp(c, d, ux), uz)
}

function fbm2(x: number, z: number, oct = 4, seed = 0) {
  let amp = 0.5
  let sum = 0
  let norm = 0
  let f = 1
  for (let o = 0; o < oct; o++) {
    sum += amp * vnoise2(x * f, z * f, seed + o * 31)
    norm += amp
    amp *= 0.5
    f *= 2.03
  }
  return sum / norm
}

/* ------------------------------------------------------------------ */
/* Environment                                                         */
/* ------------------------------------------------------------------ */

export interface EnvironmentQuality {
  high: boolean
  shadowSize: number
  treeBudget: number
}

interface AtmospherePreset {
  elev: number
  az: number
  sun: number
  sunI: number
  hemiSky: number
  hemiGround: number
  hemiI: number
  turbidity: number
  rayleigh: number
  mie: number
  clouds: number
  fog: number
  density: number
  exposure: number
  envI: number
  /** Soft additive gradient dome that paints the cinematic orange/pink/purple band. */
  veil?: { horizon: number; mid: number; top: number; strength: number }
  sunGlare?: number
}

// Soft, balanced daylight: direct sun stays moderate and exposure does the rest, so
// asphalt, kerbs and paint keep their detail instead of clipping to white.
const TIME_PRESETS: Record<string, AtmospherePreset> = {
  dawn: {
    elev: 11,
    az: 118,
    sun: 0xffb27a,
    sunI: 1.25,
    hemiSky: 0x9fb4d8,
    hemiGround: 0x4c4038,
    hemiI: 0.64,
    turbidity: 4.2,
    rayleigh: 2.3,
    mie: 0.011,
    clouds: 0.56,
    fog: 0xcdb4b0,
    density: 0.0011,
    exposure: 0.98,
    envI: 0.72,
    veil: { horizon: 0xffb08a, mid: 0xc98fb8, top: 0x5a6f9e, strength: 0.32 },
    sunGlare: 0.14,
  },
  day: {
    elev: 46,
    az: 196,
    sun: 0xfff3dc,
    sunI: 1.85,
    hemiSky: 0x9ec4ef,
    hemiGround: 0x63564a,
    hemiI: 0.84,
    turbidity: 2.6,
    rayleigh: 1.1,
    mie: 0.004,
    clouds: 0.42,
    fog: 0xc9d6e2,
    density: 0.00048,
    exposure: 1.0,
    envI: 0.86,
    veil: { horizon: 0xdfe8f2, mid: 0xb6cbe6, top: 0x8fb0dc, strength: 0.07 },
    sunGlare: 0.1,
  },
  golden: {
    elev: 12.5,
    az: 232,
    sun: 0xffc38a,
    sunI: 1.55,
    hemiSky: 0xa9b8e6,
    hemiGround: 0x5a4030,
    hemiI: 0.66,
    turbidity: 4.6,
    rayleigh: 2.0,
    mie: 0.008,
    clouds: 0.56,
    fog: 0xe2a77f,
    density: 0.00078,
    exposure: 1.0,
    envI: 0.8,
    veil: { horizon: 0xff9a5c, mid: 0xff7f9c, top: 0x7b5bc4, strength: 0.55 },
    sunGlare: 0.12,
  },
  sunset: {
    elev: 4.5,
    az: 244,
    sun: 0xff7a3c,
    sunI: 1.35,
    hemiSky: 0xb27fd6,
    hemiGround: 0x462a3c,
    hemiI: 0.6,
    turbidity: 6.8,
    rayleigh: 3.1,
    mie: 0.013,
    clouds: 0.6,
    fog: 0xe8899c,
    density: 0.00105,
    exposure: 1.0,
    envI: 0.74,
    veil: { horizon: 0xff8a42, mid: 0xff5f96, top: 0x6a3fc0, strength: 0.82 },
    sunGlare: 0.1,
  },
  dusk: {
    elev: 5,
    az: 258,
    sun: 0xff7050,
    sunI: 1.05,
    hemiSky: 0x8f7fc2,
    hemiGround: 0x38272e,
    hemiI: 0.52,
    turbidity: 6.0,
    rayleigh: 3.2,
    mie: 0.014,
    clouds: 0.6,
    fog: 0xb06f8c,
    density: 0.0012,
    exposure: 0.98,
    envI: 0.66,
    veil: { horizon: 0xff6a4a, mid: 0xc9508f, top: 0x3f3a8f, strength: 0.7 },
    sunGlare: 0.09,
  },
}

export class Environment {
  readonly sunDir = new THREE.Vector3(-0.63, 0.285, -0.6).normalize()
  readonly sky: Sky
  readonly sunLight: THREE.DirectionalLight
  readonly hemiLight: THREE.HemisphereLight
  readonly waterNormal: THREE.Texture
  readonly fogColor = new THREE.Color(0xd2b192)
  private time = 0
  private track: Track
  private terrainHalf = 1600
  private center = new THREE.Vector3()
  private concreteTex: THREE.Texture
  private renderer: THREE.WebGLRenderer
  private scene: THREE.Scene
  private baseFogDensity = 0.00068
  private drawDistance = 1
  private reflectionFactor = 1
  private baseEnvIntensity = 0.82
  private exposureScale = 1
  private lastPresetExposure = 1.02
  private shadowQuality: 'off' | 'low' | 'high' = 'high'
  private sunGlare: THREE.Sprite | null = null

  /** 0..1 rainfall intensity mirrored to the renderer (lens droplets, wet handling, audio). */
  rainAmount = 0
  private wetness = 0
  private scenery: TrackSceneryHandles | null = null
  private skyVeil!: THREE.Mesh
  private skyVeilMat!: THREE.ShaderMaterial
  private readonly stands: GrandstandInfo[] = []
  private spectators: SpectatorCrowd | null = null
  private rain: RainSystem | null = null

  constructor(scene: THREE.Scene, renderer: THREE.WebGLRenderer, track: Track, quality: EnvironmentQuality) {
    this.track = track
    this.scene = scene
    this.renderer = renderer
    this.shadowQuality = quality.shadowSize >= 2048 ? 'high' : 'low'
    this.center.set(track.bounds.centerX - 40, 0, track.bounds.centerZ)
    this.concreteTex = makeConcreteTexture(4)

    /* ---------------- renderer defaults ---------------- */
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFSoftShadowMap
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.02

    /* ---------------- atmosphere ---------------- */
    scene.fog = new THREE.FogExp2(this.fogColor.getHex(), 0.00068)
    scene.background = this.fogColor.clone()

    const sky = new Sky()
    sky.scale.setScalar(5200)
    const u = sky.material.uniforms
    u.turbidity.value = 3.2
    u.rayleigh.value = 1.45
    u.mieCoefficient.value = 0.0066
    u.mieDirectionalG.value = 0.86
    u.sunPosition.value.copy(this.sunDir)
    u.cloudCoverage.value = 0.46
    u.cloudDensity.value = 0.46
    u.cloudElevation.value = 0.42
    u.cloudScale.value = 0.00042
    u.cloudSpeed.value = 0.000035
    u.time.value = 0
    sky.frustumCulled = false
    sky.renderOrder = -2
    scene.add(sky)
    this.sky = sky

    // Soft gradient veil inside the sky dome: paints the orange → pink → purple sunset band and
    // acts as a storm haze layer for rain. It follows the camera and stays hidden when strength is 0.
    {
      const veilMat = new THREE.ShaderMaterial({
        uniforms: {
          uHorizon: { value: new THREE.Color(0xff8a42) },
          uMid: { value: new THREE.Color(0xff5f96) },
          uTop: { value: new THREE.Color(0x6a3fc0) },
          uStrength: { value: 0 },
        },
        vertexShader: /* glsl */ `
          varying vec3 vDir;
          void main() {
            vDir = position;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform vec3 uHorizon;
          uniform vec3 uMid;
          uniform vec3 uTop;
          uniform float uStrength;
          varying vec3 vDir;
          void main() {
            float h = clamp(normalize(vDir).y, -0.06, 1.0);
            float t1 = smoothstep(-0.02, 0.1, h) * (1.0 - smoothstep(0.1, 0.32, h));
            float t2 = smoothstep(0.06, 0.26, h) * (1.0 - smoothstep(0.26, 0.58, h));
            float t3 = smoothstep(0.36, 0.78, h);
            vec3 c = uHorizon * t1 + uMid * t2 + uTop * t3;
            float a = (t1 + t2 * 0.72 + t3 * 0.4) * uStrength;
            gl_FragColor = vec4(c, clamp(a, 0.0, 0.85));
          }
        `,
        transparent: true,
        depthWrite: false,
        depthTest: true,
        side: THREE.BackSide,
        fog: false,
        blending: THREE.NormalBlending,
      })
      const veil = new THREE.Mesh(new THREE.SphereGeometry(5000, 32, 16), veilMat)
      veil.frustumCulled = false
      veil.renderOrder = -1
      veil.name = 'sky-veil'
      scene.add(veil)
      this.skyVeil = veil
      this.skyVeilMat = veilMat
    }

    // soft additive glare around the sun — sells the low golden-hour light and feeds bloom on high presets
    {
      const gc = document.createElement('canvas')
      gc.width = gc.height = 256
      const g2 = gc.getContext('2d')!
      const glow = g2.createRadialGradient(128, 128, 0, 128, 128, 128)
      glow.addColorStop(0, 'rgba(255, 246, 228, 1)')
      glow.addColorStop(0.16, 'rgba(255, 216, 164, 0.6)')
      glow.addColorStop(0.46, 'rgba(255, 172, 112, 0.16)')
      glow.addColorStop(1, 'rgba(255, 150, 90, 0)')
      g2.fillStyle = glow
      g2.fillRect(0, 0, 256, 256)
      const glareTex = new THREE.CanvasTexture(gc)
      glareTex.colorSpace = THREE.SRGBColorSpace
      const glareMat = new THREE.SpriteMaterial({
        map: glareTex,
        blending: THREE.AdditiveBlending,
        transparent: true,
        depthWrite: false,
        fog: false,
        opacity: 0.12,
      })
      const glare = new THREE.Sprite(glareMat)
      glare.scale.setScalar(410)
      glare.frustumCulled = false
      scene.add(glare)
      this.sunGlare = glare
    }

    /* ---------------- lights ---------------- */
    const sun = new THREE.DirectionalLight(0xffd2a4, 1.65)
    sun.position.copy(this.sunDir).multiplyScalar(170)
    sun.castShadow = true
    sun.shadow.mapSize.set(quality.shadowSize, quality.shadowSize)
    sun.shadow.camera.left = -78
    sun.shadow.camera.right = 78
    sun.shadow.camera.top = 78
    sun.shadow.camera.bottom = -78
    sun.shadow.camera.near = 30
    sun.shadow.camera.far = 420
    sun.shadow.bias = -0.00035
    sun.shadow.normalBias = 0.045
    scene.add(sun)
    scene.add(sun.target)
    this.sunLight = sun

    const hemi = new THREE.HemisphereLight(0xa9c2e6, 0x5b4c3a, 0.68)
    scene.add(hemi)
    this.hemiLight = hemi
    const fill = new THREE.AmbientLight(0xffe3c8, 0.1)
    scene.add(fill)

    /* ---------------- IBL from the procedural sky ---------------- */
    {
      const pmrem = new THREE.PMREMGenerator(renderer)
      const envScene = new THREE.Scene()
      const envSky = new Sky()
      envSky.scale.setScalar(80)
      const eu = envSky.material.uniforms
      eu.turbidity.value = 3.2
      eu.rayleigh.value = 1.45
      eu.mieCoefficient.value = 0.0066
      eu.mieDirectionalG.value = 0.86
      eu.sunPosition.value.copy(this.sunDir)
      eu.cloudCoverage.value = 0.4
      eu.cloudDensity.value = 0.4
      eu.showSunDisc.value = 0
      envScene.add(envSky)
      const ground = new THREE.Mesh(
        new THREE.CircleGeometry(70, 24),
        new THREE.MeshBasicMaterial({ color: 0x2c2e24 }),
      )
      ground.rotation.x = -Math.PI / 2
      ground.position.y = -2.5
      envScene.add(ground)
      const rt = pmrem.fromScene(envScene, 0.022, 0.1, 300)
      scene.environment = rt.texture
      scene.environmentIntensity = 0.82
      pmrem.dispose()
    }

    /* ---------------- terrain, water, mountains ---------------- */
    this.buildTerrain(scene)
    this.waterNormal = makeWaterNormalTexture()
    this.waterNormal.wrapS = this.waterNormal.wrapT = THREE.RepeatWrapping
    this.waterNormal.repeat.set(64, 64)
    this.buildWater(scene)
    this.buildMountains(scene)

    /* ---------------- built environment ---------------- */
    this.buildPitComplex(scene)
    this.buildGrandstand(scene, track.length * 0.072, -1, 58)
    this.buildGrandstand(scene, track.length * 0.027, -1, 27)
    this.buildGrandstand(scene, track.length * 0.35, 1, 32)
    this.spectators = new SpectatorCrowd(scene, this.stands, quality.high ? 1 : 0.58)
    this.rain = new RainSystem(scene, quality.high ? 2400 : 1300)
    this.buildLightTowers(scene)
    this.buildHouses(scene)
    this.buildTrucks(scene)
    this.buildVegetation(scene, quality.treeBudget)
  }

  /* ================================================================ */
  /* Terrain                                                          */
  /* ================================================================ */

  private rawHeight(x: number, z: number) {
    const n = fbm2(x * 0.0021 + 11.3, z * 0.0021 - 4.7, 5, 3)
    const n2 = fbm2(x * 0.0075 - 3.1, z * 0.0075 + 8.2, 4, 17)
    let h = -4 + n * 28 + (n2 - 0.5) * 9
    h += 15 * fbm2(x * 0.0011 + 2.2, z * 0.0011 - 1.4, 3, 29)
    // ridge builds volume behind the circuit
    const ridge = Math.exp(-((x - 360) ** 2 / (2 * 330 ** 2) + (z - 420) ** 2 / (2 * 420 ** 2)))
    h += ridge * 26
    // coastal drop toward the west
    const wiggle = Math.sin(z * 0.0031 + x * 0.0014) * 46 + Math.sin(z * 0.0082) * 16
    const coast = smoothstep(-520, -790, x + wiggle - 30)
    h = lerp(h, -36, coast)
    return h
  }

  /** Final terrain height after blending to the circuit shelf. */
  terrainHeightAt(x: number, z: number) {
    const info = this.track.distanceToCenter(x, z, 9)
    const raw = this.rawHeight(x, z)
    const d = info.dist
    const shelf = info.y - 0.28
    if (d <= 26) return shelf
    if (d >= 96) return raw
    const t = smoothstep(26, 96, d)
    let h = lerp(shelf, raw, t)
    h = Math.max(h, shelf - (d - 26) * 0.24)
    h = Math.min(h, shelf + (d - 26) * 0.42)
    return h
  }

  private buildTerrain(scene: THREE.Scene) {
    const SEG = 300
    const half = this.terrainHalf
    const step = (half * 2) / SEG
    const cx = this.center.x
    const cz = this.center.z
    const grassTex = makeGrassTexture(4)
    grassTex.repeat.set(1, 1)

    const cols = SEG + 1
    const positions = new Float32Array(cols * cols * 3)
    const uvs = new Float32Array(cols * cols * 2)
    const colors = new Float32Array(cols * cols * 3)
    const indices: number[] = []

    const cDark = new THREE.Color(0x3d4a25)
    const cMid = new THREE.Color(0x5c6836)
    const cDry = new THREE.Color(0x8b7c4d)
    const cRock = new THREE.Color(0x6e6a60)
    const cSand = new THREE.Color(0x8e7a5b)
    const tmp = new THREE.Color()
    const tmp2 = new THREE.Color()

    let p = 0
    let q = 0
    let c = 0
    for (let iz = 0; iz < cols; iz++) {
      for (let ix = 0; ix < cols; ix++) {
        const x = cx - half + ix * step
        const z = cz - half + iz * step
        const info = this.track.distanceToCenter(x, z, 9)
        const raw = this.rawHeight(x, z)
        const d = info.dist
        const shelf = info.y - 0.28
        let h: number
        if (d <= 26) h = shelf
        else if (d >= 96) h = raw
        else {
          const t = smoothstep(26, 96, d)
          h = lerp(shelf, raw, t)
          h = Math.max(h, shelf - (d - 26) * 0.24)
          h = Math.min(h, shelf + (d - 26) * 0.42)
        }
        positions[p++] = x
        positions[p++] = h
        positions[p++] = z
        uvs[q++] = x / 17
        uvs[q++] = z / 17

        const patch = fbm2(x * 0.013 + 3, z * 0.013 - 9, 4, 51)
        const fine = fbm2(x * 0.05, z * 0.05, 2, 61)
        tmp.copy(cMid)
        tmp.lerp(cDark, clamp((patch - 0.38) * 1.8, 0, 1))
        tmp.lerp(cDry, clamp((fbm2(x * 0.021 - 4, z * 0.021 + 7, 3, 73) - 0.58) * 3.4, 0, 0.75))
        tmp.lerp(cRock, clamp((h - 26) / 34, 0, 0.85))
        tmp.lerp(cSand, clamp((-10 - h) / 10, 0, 1))
        tmp2.setScalar(0.9 + fine * 0.2)
        tmp.multiply(tmp2)
        colors[c++] = tmp.r
        colors[c++] = tmp.g
        colors[c++] = tmp.b
      }
    }
    for (let iz = 0; iz < SEG; iz++) {
      for (let ix = 0; ix < SEG; ix++) {
        const a = iz * cols + ix
        const b = a + 1
        const d = a + cols
        const e = d + 1
        indices.push(a, d, b, b, d, e)
      }
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2))
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    geo.setIndex(indices)
    geo.computeVertexNormals()
    geo.computeBoundingSphere()

    const mat = new THREE.MeshStandardMaterial({
      map: grassTex,
      vertexColors: true,
      roughness: 0.98,
      metalness: 0,
      envMapIntensity: 0.25,
    })
    const terrain = new THREE.Mesh(geo, mat)
    terrain.receiveShadow = true
    terrain.name = 'terrain'
    scene.add(terrain)
  }

  private buildWater(scene: THREE.Scene) {
    const geo = new THREE.PlaneGeometry(7600, 7000, 1, 1)
    geo.rotateX(-Math.PI / 2)
    const mat = new THREE.MeshPhysicalMaterial({
      color: 0x173a47,
      roughness: 0.15,
      metalness: 0.42,
      clearcoat: 0.85,
      clearcoatRoughness: 0.08,
      envMapIntensity: 1.25,
      normalMap: this.waterNormal,
      normalScale: new THREE.Vector2(0.55, 0.55),
    })
    const water = new THREE.Mesh(geo, mat)
    water.position.set(-2400, -16.2, 0)
    water.name = 'sea'
    scene.add(water)
  }

  private buildMountains(scene: THREE.Scene) {
    const makeRing = (radius: number, width: number, minH: number, maxH: number, color: number, seed: number, segs = 150) => {
      const rows = 5
      const pos: number[] = []
      const idx: number[] = []
      const heights: number[] = []
      for (let s = 0; s <= segs; s++) {
        const a = (s / segs) * Math.PI * 2
        const n = fbm2(Math.cos(a) * 3.1 + 10, Math.sin(a) * 3.1 - 4, 4, seed)
        const jag = vnoise2(s * 0.77 + 3, seed * 0.31, seed + 5)
        const h = minH + (maxH - minH) * clamp(n * 1.15 + (jag - 0.5) * 0.28, 0, 1)
        for (let r = 0; r < rows; r++) {
          const rt = r / (rows - 1)
          const rr = radius + width * 0.5 - width * rt
          const profile = rt === 0 || rt === 1 ? -38 : rt === 0.5 ? h : rt < 0.5 ? lerp(-38, h, smoothstep(0, 0.5, rt) * 0.35 + 0.55) : lerp(h, -38, smoothstep(0.5, 1, rt))
          const yy = rt === 0.3 ? lerp(-38, h, 0.58) : profile
          pos.push(Math.cos(a) * rr + this.center.x, yy, Math.sin(a) * rr + this.center.z)
        }
        heights.push(h)
      }
      for (let s = 0; s < segs; s++) {
        for (let r = 0; r < rows - 1; r++) {
          const a = s * rows + r
          const b = a + 1
          const c = a + rows
          const d = c + 1
          idx.push(a, c, b, b, c, d)
        }
      }
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
      g.setIndex(idx)
      g.computeVertexNormals()
      const m = new THREE.MeshStandardMaterial({ color, roughness: 1, metalness: 0, flatShading: true, side: THREE.DoubleSide })
      const mesh = new THREE.Mesh(g, m)
      mesh.frustumCulled = false
      return mesh
    }
    scene.add(makeRing(2000, 900, 170, 420, 0x67727d, 5))
    scene.add(makeRing(3000, 1300, 300, 680, 0x7c8893, 12, 120))
  }

  /* ================================================================ */
  /* Vegetation                                                       */
  /* ================================================================ */

  private buildVegetation(scene: THREE.Scene, budget: number) {
    const rng = makeRng(20260417)
    const startExclusion = (x: number, z: number) => x > -95 && x < 115 && z > -160 && z < 190
    type Tree = { x: number; y: number; z: number; scale: number; rot: number; tint: number; sy: number }
    const pines: Tree[] = []
    const leafy: Tree[] = []
    const pineTarget = Math.round(budget * 0.64)
    const leafTarget = Math.round(budget * 0.36)

    let attempts = 0
    while ((pines.length < pineTarget || leafy.length < leafTarget) && attempts < budget * 26) {
      attempts++
      const ang = rng() * Math.PI * 2
      const rad = Math.sqrt(rng()) * 1180
      const x = this.center.x + Math.cos(ang) * rad * 1.02
      const z = this.center.z + Math.sin(ang) * rad
      if (x < -500 + Math.sin(z * 0.01) * 35) continue
      if (startExclusion(x, z)) continue
      const coarse = this.track.distanceToCenter(x, z, 10)
      if (coarse.dist < 46) continue
      if (coarse.dist < 90 && rng() > 0.55) continue
      const h = this.terrainHeightAt(x, z)
      if (h < -9) continue
      const grove = fbm2(x * 0.009 + 2.2, z * 0.009 - 5.1, 3, 87)
      if (grove < 0.4 && rng() > 0.18) continue
      const isPine = pines.length < pineTarget && (leafy.length >= leafTarget || grove > 0.47 || rng() < 0.68)
      const scale = lerp(0.62, 1.32, rng()) * (coarse.dist < 110 ? 0.86 : 1)
      const tree: Tree = {
        x,
        y: h - 0.15,
        z,
        scale,
        sy: lerp(0.9, 1.22, rng()),
        rot: rng() * Math.PI * 2,
        tint: rng(),
      }
      if (isPine) pines.push(tree)
      else if (leafy.length < leafTarget) leafy.push(tree)
    }

    const makeInstances = (
      data: Tree[],
      trunkGeo: THREE.BufferGeometry,
      foliageGeo: THREE.BufferGeometry,
      palette: number[],
      name: string,
    ) => {
      const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4a392a, roughness: 0.96, metalness: 0 })
      const leafMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.93, metalness: 0, envMapIntensity: 0.35 })
      const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, data.length)
      const leaves = new THREE.InstancedMesh(foliageGeo, leafMat, data.length)
      const m = new THREE.Matrix4()
      const quat = new THREE.Quaternion()
      const up = new THREE.Vector3(0, 1, 0)
      const col = new THREE.Color()
      data.forEach((t, i) => {
        quat.setFromAxisAngle(up, t.rot)
        m.compose(new THREE.Vector3(t.x, t.y, t.z), quat, new THREE.Vector3(t.scale, t.scale * t.sy, t.scale))
        trunks.setMatrixAt(i, m)
        leaves.setMatrixAt(i, m)
        const p0 = new THREE.Color(palette[Math.floor(t.tint * palette.length) % palette.length])
        const p1 = new THREE.Color(palette[(Math.floor(t.tint * palette.length) + 1) % palette.length])
        col.copy(p0).lerp(p1, (t.tint * 7) % 1)
        col.multiplyScalar(0.86 + t.tint * 0.26)
        leaves.setColorAt(i, col)
      })
      trunks.instanceMatrix.needsUpdate = true
      leaves.instanceMatrix.needsUpdate = true
      if (leaves.instanceColor) leaves.instanceColor.needsUpdate = true
      trunks.castShadow = true
      trunks.receiveShadow = true
      leaves.castShadow = true
      leaves.receiveShadow = true
      trunks.name = `${name}-trunks`
      leaves.name = `${name}-canopy`
      scene.add(trunks)
      scene.add(leaves)
    }

    // pines
    if (pines.length) {
      const trunk = new THREE.CylinderGeometry(0.16, 0.32, 4.9, 6)
      trunk.translate(0, 2.45, 0)
      const c1 = new THREE.ConeGeometry(2.55, 5.2, 9)
      c1.translate(0, 5.15, 0)
      const c2 = new THREE.ConeGeometry(1.95, 4.3, 9)
      c2.translate(0, 7.25, 0)
      const c3 = new THREE.ConeGeometry(1.3, 3.5, 8)
      c3.translate(0, 9.35, 0)
      const foliage = mergeGeometries([c1, c2, c3], false)!
      makeInstances(pines, trunk, foliage, [0x32451f, 0x3e5127, 0x4a5a2d, 0x2b3d21, 0x566035], 'pine')
    }
    // broadleaf
    if (leafy.length) {
      const trunk = new THREE.CylinderGeometry(0.2, 0.38, 4.4, 6)
      trunk.translate(0, 2.2, 0)
      const blobs: THREE.BufferGeometry[] = []
      const makeBlob = (r: number, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1) => {
        const g = new THREE.IcosahedronGeometry(r, 1)
        g.scale(sx, sy, sz)
        g.translate(x, y, z)
        return g
      }
      blobs.push(makeBlob(2.5, 0, 5.8, 0, 1.15, 0.86, 1.05))
      blobs.push(makeBlob(1.9, 1.9, 5.0, 0.6, 1, 0.9, 1))
      blobs.push(makeBlob(1.8, -1.8, 5.2, -0.5, 1, 0.86, 1))
      blobs.push(makeBlob(1.6, 0.3, 7.0, -1.1, 1.05, 0.82, 1))
      blobs.push(makeBlob(1.5, -0.4, 5.4, 1.7, 1, 0.88, 0.95))
      const foliage = mergeGeometries(blobs, false)!
      makeInstances(leafy, trunk, foliage, [0x4f5a2b, 0x626a33, 0x6f7038, 0x7d7140, 0x485426], 'oak')
    }

    // low shrubs / scrub along the verges
    const shrubGeo = new THREE.IcosahedronGeometry(0.85, 1)
    shrubGeo.scale(1.15, 0.72, 1.0)
    const shrubMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, metalness: 0 })
    const shrubs: { x: number; y: number; z: number; s: number; r: number; c: THREE.Color }[] = []
    const palette = [0x4d5a2a, 0x637039, 0x77743d, 0x3f4d24, 0x8a7f49]
    for (let k = 0; k < 900 && shrubs.length < 300; k++) {
      const s = rng() * this.track.length
      const side = rng() < 0.5 ? -1 : 1
      const pt = this.track.pointAt(s)
      const fi = Math.floor((s / this.track.length) * this.track.N) % this.track.N
      const wall = side > 0 ? this.track.wallRight[fi] : this.track.wallLeft[fi]
      const lat = side * (wall + 2.2 + rng() * 22)
      const x = pt.x + pt.rx * lat
      const z = pt.z + pt.rz * lat
      if (startExclusion(x, z)) continue
      if (this.track.distanceToCenter(x, z, 8).dist < wall + 1.4) continue
      const y = this.terrainHeightAt(x, z)
      if (y < -8) continue
      const c = new THREE.Color(palette[Math.floor(rng() * palette.length)]).multiplyScalar(0.82 + rng() * 0.36)
      shrubs.push({ x, y, z, s: 0.55 + rng() * 1.1, r: rng() * Math.PI * 2, c })
    }
    const shrubMesh = new THREE.InstancedMesh(shrubGeo, shrubMat, shrubs.length)
    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    shrubs.forEach((sh, i) => {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), sh.r)
      m.compose(new THREE.Vector3(sh.x, sh.y + 0.25 * sh.s, sh.z), q, new THREE.Vector3(sh.s, sh.s * 0.9, sh.s))
      shrubMesh.setMatrixAt(i, m)
      shrubMesh.setColorAt(i, sh.c)
    })
    shrubMesh.castShadow = true
    shrubMesh.receiveShadow = true
    scene.add(shrubMesh)
  }

  /* ================================================================ */
  /* Grandstand                                                       */
  /* ================================================================ */

  private buildGrandstand(scene: THREE.Scene, sCenter: number, side: number, length: number) {
    const track = this.track
    const pt = track.pointAt(sCenter)
    const g = new THREE.Group()
    g.position.set(pt.x, pt.y - 0.35, pt.z)
    g.rotation.y = Math.atan2(pt.fwdX, pt.fwdZ)

    const concrete = new THREE.MeshStandardMaterial({ map: this.concreteTex, color: 0xcfcac0, roughness: 0.88, metalness: 0.02 })
    const concreteDark = new THREE.MeshStandardMaterial({ map: this.concreteTex, color: 0x77746e, roughness: 0.9, metalness: 0.02 })
    const steel = new THREE.MeshStandardMaterial({ color: 0xdedbd4, roughness: 0.45, metalness: 0.6 })
    const roofMat = new THREE.MeshStandardMaterial({ color: 0xd9d6cf, roughness: 0.55, metalness: 0.35 })
    const fasciaMat = new THREE.MeshStandardMaterial({ color: 0xe8e4dc, roughness: 0.45, metalness: 0.2 })
    const accentMat = new THREE.MeshStandardMaterial({
      color: 0xff4a1c,
      roughness: 0.4,
      metalness: 0.25,
      emissive: 0xff3b12,
      emissiveIntensity: 0.2,
    })
    const lightMat = new THREE.MeshStandardMaterial({
      color: 0xfff3df,
      emissive: 0xffe6c0,
      emissiveIntensity: 1.6,
      roughness: 0.4,
    })
    const crowd = makeCrowdTexture()
    crowd.wrapS = THREE.RepeatWrapping
    crowd.wrapT = THREE.ClampToEdgeWrapping
    const crowdMat = new THREE.MeshStandardMaterial({
      map: crowd,
      emissiveMap: crowd,
      emissive: 0xffffff,
      emissiveIntensity: 0.16,
      roughness: 0.9,
      side: THREE.DoubleSide,
    })

    const D = 14.2
    const H = 8.6
    const rows = 10
    const xFront = side * (ROAD_HALF + 7.3)
    const xAt = (t: number) => xFront + side * D * t
    this.stands.push({ x: pt.x, y: pt.y - 0.35, z: pt.z, yaw: Math.atan2(pt.fwdX, pt.fwdZ), side, xFront, D, H, rows, length })

    // stepped terrace
    for (let r = 0; r < rows; r++) {
      const stepD = D / rows
      const stepH = H / rows
      const bx = new THREE.Mesh(new THREE.BoxGeometry(stepD + 0.03, stepH * (r + 1), length), r % 2 === 0 ? concrete : concreteDark)
      bx.position.set(xAt((r + 0.5) / rows), (stepH * (r + 1)) / 2, 0)
      bx.castShadow = true
      bx.receiveShadow = true
      g.add(bx)
    }
    // crowd plane
    {
      const repU = Math.max(1.2, length / 21)
      const p: number[] = []
      const uv: number[] = []
      const idx: number[] = []
      const push = (x: number, y: number, z: number, u: number, v: number) => {
        p.push(x, y, z)
        uv.push(u, v)
      }
      const yT = (t: number) => H * t + 0.62
      push(xAt(0.035), yT(0.035), -length / 2, 0, 0)
      push(xAt(0.035), yT(0.035), length / 2, repU, 0)
      push(xAt(0.985), yT(0.985), length / 2, repU, 1)
      push(xAt(0.985), yT(0.985), -length / 2, 0, 1)
      idx.push(0, 1, 2, 0, 2, 3)
      const geo = new THREE.BufferGeometry()
      geo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3))
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
      geo.setIndex(idx)
      geo.computeVertexNormals()
      const plane = new THREE.Mesh(geo, crowdMat)
      plane.receiveShadow = true
      g.add(plane)
    }
    // back wall
    const backWall = new THREE.Mesh(new THREE.BoxGeometry(0.5, H + 1.6, length + 0.8), concreteDark)
    backWall.position.set(xAt(1) + side * 0.22, (H + 1.6) / 2 - 0.3, 0)
    backWall.castShadow = true
    backWall.receiveShadow = true
    g.add(backWall)

    // roof group with slope
    const roofY = H + 4.4
    const roofW = D + 4.6
    const roofG = new THREE.Group()
    roofG.position.set(xFront + side * (D / 2 - 0.9), roofY, 0)
    roofG.rotation.z = side * 0.062
    const roof = new THREE.Mesh(new THREE.BoxGeometry(roofW, 0.32, length + 3.6), roofMat)
    roof.castShadow = true
    roofG.add(roof)
    const fascia = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.62, length + 3.7), fasciaMat)
    fascia.position.set(-side * (roofW / 2 - 0.08), -0.05, 0)
    roofG.add(fascia)
    const accent = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.12, length + 3.72), accentMat)
    accent.position.set(-side * (roofW / 2 - 0.06), -0.4, 0)
    roofG.add(accent)
    for (const off of [-3.6, 0, 3.6]) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.06, length * 0.86), lightMat)
      strip.position.set(off, -0.2, 0)
      roofG.add(strip)
    }
    g.add(roofG)

    // support columns
    const bb = new BeamBuilder()
    const roofLocalY = (xLocal: number) => roofY + Math.sin(side * 0.062) * (xLocal - roofG.position.x)
    for (const oz of [-length / 2 + 2.5, -length / 6, length / 6, length / 2 - 2.5]) {
      bb.add(new THREE.Vector3(xAt(1.04) + side * 0.25, -0.4, oz), new THREE.Vector3(xAt(1.04) + side * 0.25, roofLocalY(xAt(1.04) + side * 0.25), oz), 0.28, 0.28)
      bb.add(new THREE.Vector3(xAt(0.02), -0.4, oz), new THREE.Vector3(xAt(0.02), roofLocalY(xAt(0.02)), oz), 0.17, 0.17)
    }
    const columns = bb.build(steel, true, true)
    g.add(columns)

    // press box on the roof's back edge
    const press = new THREE.Mesh(new THREE.BoxGeometry(4.2, 2.1, length * 0.36), concreteDark)
    press.position.set(xAt(0.82), roofY + 1.35, -length * 0.16)
    press.rotation.z = side * 0.062
    press.castShadow = true
    g.add(press)
    const pressGlass = new THREE.Mesh(
      new THREE.BoxGeometry(0.1, 1.2, length * 0.335),
      new THREE.MeshStandardMaterial({ color: 0x15222b, metalness: 0.8, roughness: 0.08, envMapIntensity: 1.6 }),
    )
    pressGlass.position.set(press.position.x - side * 2.12, roofY + 1.35, -length * 0.16)
    pressGlass.rotation.z = side * 0.062
    g.add(pressGlass)

    scene.add(g)
  }

  /* ================================================================ */
  /* Pit complex, paddock and control tower                           */
  /* ================================================================ */

  private buildPitComplex(scene: THREE.Scene) {
    const g = new THREE.Group()
    const baseY = 1.55
    const concrete = new THREE.MeshStandardMaterial({ map: this.concreteTex, color: 0xd4cfc5, roughness: 0.85, metalness: 0.02 })
    const concreteDark = new THREE.MeshStandardMaterial({ map: this.concreteTex, color: 0x8f8b84, roughness: 0.9, metalness: 0.02 })
    const steel = new THREE.MeshStandardMaterial({ color: 0x2d3238, roughness: 0.4, metalness: 0.85 })
    const glass = new THREE.MeshStandardMaterial({
      color: 0x152530,
      roughness: 0.07,
      metalness: 0.8,
      envMapIntensity: 1.8,
    })
    const accent = new THREE.MeshStandardMaterial({
      color: 0xff4a1c,
      roughness: 0.4,
      metalness: 0.2,
      emissive: 0xff3a12,
      emissiveIntensity: 0.25,
    })
    const warmLight = new THREE.MeshStandardMaterial({
      color: 0xfff2dd,
      emissive: 0xffdfb6,
      emissiveIntensity: 1.7,
      roughness: 0.5,
    })
    const whiteLine = new THREE.MeshStandardMaterial({ color: 0xe6e1d4, roughness: 0.8 })
    const pitSurfaceMat = new THREE.MeshStandardMaterial({ map: this.concreteTex, color: 0x53565c, roughness: 0.92, metalness: 0.03 })

    const box = (w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number, cast = true, receive = true) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat)
      m.position.set(x, y, z)
      m.castShadow = cast
      m.receiveShadow = receive
      g.add(m)
      return m
    }

    // pit lane slab + markings
    box(9.8, 0.55, 166, pitSurfaceMat, 20.5, baseY + 0.34, 28, false, true)
    box(0.18, 0.012, 162, whiteLine, 25.25, baseY + 0.622, 28, false, false)
    box(0.18, 0.012, 162, whiteLine, 15.85, baseY + 0.622, 28, false, false)
    for (let k = 0; k < 12; k++) {
      box(3.0, 0.012, 0.16, whiteLine, 20.5, baseY + 0.622, 4 + k * 9.4, false, false)
    }
    // pit wall
    box(0.5, 1.35, 158, concrete, 14.9, baseY + 1.05, 28, true, true)
    box(0.56, 0.16, 158, accent, 14.9, baseY + 1.74, 28, false, false)
    // timing stand on the pit wall
    box(3.0, 2.5, 7.0, concreteDark, 16.9, baseY + 2.1, 58, true, true)
    box(0.12, 1.1, 6.4, glass, 18.42, baseY + 2.65, 58, false, false)
    box(3.4, 0.18, 7.6, steel, 16.8, baseY + 3.45, 58, true, true)

    // main pit building
    const bx = 35.5
    const bz = 48
    box(15, 6.6, 104, concrete, bx, baseY + 3.35, bz, true, true)
    box(16.8, 0.36, 106, concreteDark, bx - 0.7, baseY + 4.15, bz, true, true)
    box(18.6, 0.42, 108, concreteDark, bx - 1.2, baseY + 6.95, bz, true, true)
    box(0.2, 0.38, 108.15, accent, bx - 10.45, baseY + 6.98, bz, false, false)
    // glass hospitality band + mullions
    box(0.12, 2.25, 98, glass, bx - 7.57, baseY + 5.52, bz, false, false)
    for (let z = 0; z <= 98; z += 3.6) {
      box(0.16, 2.3, 0.1, steel, bx - 7.66, baseY + 5.52, z - 0.5, false, false)
    }
    box(0.16, 0.12, 99, steel, bx - 7.66, baseY + 6.64, bz, false, false)
    // canopy columns
    const bb = new BeamBuilder()
    for (let z = 0; z <= 96; z += 12) {
      bb.add(new THREE.Vector3(bx - 9.2, baseY + 0.6, z), new THREE.Vector3(bx - 9.2, baseY + 6.82, z), 0.3, 0.3)
    }
    g.add(bb.build(steel, true, true))

    // garages
    const garageTex = (teamColor: string) => makeGarageTexture(teamColor)
    const liveryCss = DRIVERS.map((d) => '#' + new THREE.Color(d.livery.primary).getHexString())
    for (let i = 0; i < 8; i++) {
      const z = 3.5 + i * 12.6
      const color = liveryCss[i % liveryCss.length]
      const tex = garageTex(color)
      const mat = new THREE.MeshStandardMaterial({
        map: tex,
        emissiveMap: tex,
        emissive: 0xffffff,
        emissiveIntensity: 0.5,
        roughness: 0.45,
        metalness: 0.1,
      })
      const door = new THREE.Mesh(new THREE.PlaneGeometry(9.2, 2.95), mat)
      door.position.set(bx - 7.52, baseY + 1.62, z)
      door.rotation.y = -Math.PI / 2
      g.add(door)
      // header board
      const boardTex = makeBoardTexture(BOARD_VARIANTS[i % BOARD_VARIANTS.length])
      const boardMat = new THREE.MeshStandardMaterial({
        map: boardTex,
        emissiveMap: boardTex,
        emissive: 0xffffff,
        emissiveIntensity: 0.32,
        roughness: 0.5,
      })
      const header = new THREE.Mesh(new THREE.PlaneGeometry(9.0, 1.75), boardMat)
      header.position.set(bx - 7.55, baseY + 3.74, z)
      header.rotation.y = -Math.PI / 2
      g.add(header)
      // light under canopy
      box(0.22, 0.06, 5.4, warmLight, bx - 8.7, baseY + 4.02, z, false, false)
      // tyre stack outside the garage
      const tyreMat = new THREE.MeshStandardMaterial({ color: 0x121315, roughness: 0.9 })
      for (let t = 0; t < 3; t++) {
        const tyre = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.15, 7, 14), tyreMat)
        tyre.rotation.x = Math.PI / 2
        tyre.position.set(bx - 9.1, baseY + 0.72 + t * 0.29, z + 5.0)
        tyre.castShadow = true
        g.add(tyre)
      }
    }

    // big roof sign facing the circuit
    const signTex = makeBoardTexture({
      bg: '#0d0f11',
      fg: '#f2efe8',
      accent: '#ff4a1c',
      text: 'APEX//RACING',
      sub: 'VALE CIRCUIT · PIT COMPLEX',
      style: 'solid',
    })
    const signMat = new THREE.MeshStandardMaterial({
      map: signTex,
      emissiveMap: signTex,
      emissive: 0xffffff,
      emissiveIntensity: 0.4,
      roughness: 0.5,
      side: THREE.DoubleSide,
    })
    const roofSign = new THREE.Mesh(new THREE.PlaneGeometry(23, 5.0), signMat)
    roofSign.position.set(bx - 9.6, baseY + 8.6, 34)
    roofSign.rotation.y = -Math.PI / 2
    g.add(roofSign)
    const signFrame = box(0.3, 5.2, 23.3, steel, bx - 9.45, baseY + 8.6, 34, true, false)
    void signFrame
    // sign supports
    const sb = new BeamBuilder()
    for (const z of [24.5, 34, 43.5]) {
      sb.add(new THREE.Vector3(bx - 9.3, baseY + 7.15, z), new THREE.Vector3(bx - 9.3, baseY + 11.2, z), 0.2, 0.2)
      sb.add(new THREE.Vector3(bx - 9.3, baseY + 11.0, z), new THREE.Vector3(bx - 5.2, baseY + 7.15, z), 0.1, 0.1)
    }
    sb.add(new THREE.Vector3(bx - 9.3, baseY + 11.1, 23.5), new THREE.Vector3(bx - 9.3, baseY + 11.1, 44.5), 0.16, 0.16)
    g.add(sb.build(steel, true, false))

    // control tower
    const tx = 40
    const tz = -17
    box(11, 8.2, 11, concrete, tx, baseY + 3.9, tz, true, true)
    box(12, 0.35, 12, concreteDark, tx, baseY + 8.1, tz, true, true)
    box(10.2, 5.4, 10.2, glass, tx, baseY + 10.9, tz, false, false)
    box(11.2, 0.4, 11.2, concreteDark, tx, baseY + 13.7, tz, true, true)
    box(8.4, 2.2, 8.4, concrete, tx, baseY + 14.95, tz, true, true)
    box(10.0, 0.25, 10.0, steel, tx, baseY + 15.2, tz, true, true)
    box(10.08, 0.22, 10.08, accent, tx, baseY + 8.3, tz, false, false)
    for (let zz = tz - 4.5; zz <= tz + 4.5; zz += 2.25) {
      box(0.14, 5.5, 0.14, steel, tx - 5.15, baseY + 10.9, zz, false, false)
    }
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.2, 8.5, 8), steel)
    mast.position.set(tx + 1.5, baseY + 19.2, tz + 1.2)
    mast.castShadow = true
    g.add(mast)
    const beacon = new THREE.Mesh(
      new THREE.SphereGeometry(0.22, 10, 8),
      new THREE.MeshStandardMaterial({ color: 0xff3a1a, emissive: 0xff2a10, emissiveIntensity: 4, roughness: 0.4 }),
    )
    beacon.position.set(tx + 1.5, baseY + 23.5, tz + 1.2)
    g.add(beacon)

    // paddock fencing behind pit lane
    box(0.08, 2.3, 150, steel, 48, baseY + 1.3, 35, false, false)

    scene.add(g)
  }

  /* ================================================================ */
  /* Light towers, houses, team trucks                                */
  /* ================================================================ */

  private buildLightTowers(scene: THREE.Scene) {
    const steel = new THREE.MeshStandardMaterial({ color: 0x9a9ea2, roughness: 0.45, metalness: 0.7 })
    const dark = new THREE.MeshStandardMaterial({ color: 0x262a2e, roughness: 0.5, metalness: 0.6 })
    const lamp = new THREE.MeshStandardMaterial({ color: 0xfff4e2, emissive: 0xffe8c5, emissiveIntensity: 2.4, roughness: 0.3 })
    const poleGeo = new THREE.CylinderGeometry(0.13, 0.26, 15.6, 8)
    const bankGeo = new THREE.BoxGeometry(3.6, 1.25, 0.36)
    const lampGeo = new THREE.BoxGeometry(0.42, 0.56, 0.08)
    const fracs = [0.075, 0.235, 0.395, 0.55, 0.7, 0.875]
    fracs.forEach((frac, idx) => {
      const s = frac * this.track.length
      const fi = Math.floor((s / this.track.length) * this.track.N) % this.track.N
      const side = idx % 2 === 0 ? 1 : -1
      const p = this.track.points[fi]
      const wall = side > 0 ? this.track.wallRight[fi] : this.track.wallLeft[fi]
      const lat = side * (wall + 3.2)
      const x = p.x + this.track.rx[fi] * lat
      const z = p.z + this.track.rz[fi] * lat
      const g = new THREE.Group()
      g.position.set(x, p.y - 0.3, z)
      // local +Z points toward the track
      const trackYaw = Math.atan2(this.track.fwdX[fi], this.track.fwdZ[fi])
      g.rotation.y = trackYaw + (side > 0 ? Math.PI / 2 : -Math.PI / 2)
      const pole = new THREE.Mesh(poleGeo, steel)
      pole.position.y = 7.8
      pole.castShadow = true
      g.add(pole)
      const bank = new THREE.Mesh(bankGeo, dark)
      bank.position.set(0, 15.1, 0.25)
      bank.castShadow = true
      g.add(bank)
      for (let k = 0; k < 6; k++) {
        const l = new THREE.Mesh(lampGeo, lamp)
        l.position.set(-1.4 + k * 0.56, 15.1, 0.46)
        g.add(l)
      }
      const cross = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.14, 0.14), steel)
      cross.position.set(0, 14.35, 0.2)
      g.add(cross)
      // small base cabinet
      const cab = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.2, 0.8), dark)
      cab.position.set(1.4, 0.6, -0.2)
      cab.castShadow = true
      g.add(cab)
      scene.add(g)
    })
  }

  private buildHouses(scene: THREE.Scene) {
    const spots = [
      { x: -170, z: 365, yaw: 0.4, s: 1.05 },
      { x: 165, z: 320, yaw: -0.5, s: 1.15 },
      { x: -520, z: 195, yaw: 1.1, s: 0.95 },
      { x: 190, z: -330, yaw: 2.4, s: 1.1 },
      { x: -445, z: -260, yaw: -0.7, s: 1.0 },
      { x: 45, z: -405, yaw: 0.15, s: 0.9 },
    ]
    const wallMats = [
      new THREE.MeshStandardMaterial({ map: this.concreteTex, color: 0xdccfb8, roughness: 0.92 }),
      new THREE.MeshStandardMaterial({ map: this.concreteTex, color: 0xcbb89b, roughness: 0.92 }),
      new THREE.MeshStandardMaterial({ map: this.concreteTex, color: 0xd7b9a2, roughness: 0.92 }),
    ]
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x9e5137, roughness: 0.88 })
    const roofMat2 = new THREE.MeshStandardMaterial({ color: 0x7a4a38, roughness: 0.9 })
    const windowMat = new THREE.MeshStandardMaterial({ color: 0x1a2429, roughness: 0.15, metalness: 0.65, envMapIntensity: 1.2 })
    const shutterMat = new THREE.MeshStandardMaterial({ color: 0x334636, roughness: 0.8 })
    spots.forEach((sp, i) => {
      const nearest = this.track.distanceToCenter(sp.x, sp.z, 6)
      if (nearest.dist < 70) return
      const y = this.terrainHeightAt(sp.x, sp.z)
      if (y < -8) return
      const g = new THREE.Group()
      g.position.set(sp.x, y - 0.4, sp.z)
      g.rotation.y = sp.yaw
      g.scale.setScalar(sp.s)
      const wall = wallMats[i % wallMats.length]
      const body = new THREE.Mesh(new THREE.BoxGeometry(10, 5.6, 8), wall)
      body.position.y = 2.8
      body.castShadow = true
      body.receiveShadow = true
      g.add(body)
      const roof = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 7.4, 3.3, 4), i % 2 ? roofMat : roofMat2)
      roof.rotation.y = Math.PI / 4
      roof.scale.set(1.1, 1, 0.9)
      roof.position.y = 7.25
      roof.castShadow = true
      g.add(roof)
      const chim = new THREE.Mesh(new THREE.BoxGeometry(0.7, 2.2, 0.7), wall)
      chim.position.set(2.5, 8.1, -1.2)
      chim.castShadow = true
      g.add(chim)
      for (let k = -1; k <= 1; k++) {
        const win = new THREE.Mesh(new THREE.BoxGeometry(1.25, 1.5, 0.08), windowMat)
        win.position.set(k * 2.9, 3.6, 4.02)
        g.add(win)
        const shL = new THREE.Mesh(new THREE.BoxGeometry(0.34, 1.55, 0.07), shutterMat)
        shL.position.set(k * 2.9 - 0.8, 3.6, 4.03)
        g.add(shL)
        const shR = shL.clone()
        shR.position.x = k * 2.9 + 0.8
        g.add(shR)
        const winSide = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.5, 1.25), windowMat)
        winSide.position.set(5.02, 3.6, k * 2.0)
        g.add(winSide)
      }
      const door = new THREE.Mesh(new THREE.BoxGeometry(1.2, 2.4, 0.1), new THREE.MeshStandardMaterial({ color: 0x4a3323, roughness: 0.8 }))
      door.position.set(0, 1.25, 4.03)
      g.add(door)
      // low stone wall / terrace
      const terrace = new THREE.Mesh(new THREE.BoxGeometry(13, 0.6, 11), wall)
      terrace.position.y = 0.1
      terrace.receiveShadow = true
      terrace.castShadow = true
      g.add(terrace)
      scene.add(g)
    })
  }

  private buildTrucks(scene: THREE.Scene) {
    const baseY = 2.2
    const trailerMat = new THREE.MeshStandardMaterial({ color: 0xe6e2da, roughness: 0.5, metalness: 0.35, envMapIntensity: 1.0 })
    const cabMat = new THREE.MeshStandardMaterial({ color: 0x24282d, roughness: 0.45, metalness: 0.5 })
    const windowMat = new THREE.MeshStandardMaterial({ color: 0x0c141b, roughness: 0.08, metalness: 0.8, envMapIntensity: 1.6 })
    const wheelMat = new THREE.MeshStandardMaterial({ color: 0x0e0e10, roughness: 0.9 })
    const zs = [4, 26, 48, 70, 92]
    zs.forEach((z, i) => {
      const driver = DRIVERS[(i + 1) % DRIVERS.length]
      const stripeMat = new THREE.MeshStandardMaterial({
        color: driver.livery.primary,
        roughness: 0.4,
        metalness: 0.35,
      })
      const g = new THREE.Group()
      g.position.set(57, baseY, z)
      const trailer = new THREE.Mesh(new THREE.BoxGeometry(2.7, 3.3, 11.8), trailerMat)
      trailer.position.set(0, 2.45, 0.6)
      trailer.castShadow = true
      trailer.receiveShadow = true
      g.add(trailer)
      const stripeMesh = new THREE.Mesh(new THREE.BoxGeometry(2.76, 0.78, 11.86), stripeMat)
      stripeMesh.position.set(0, 1.7, 0.6)
      g.add(stripeMesh)
      const roofUnit = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.35, 3.0), cabMat)
      roofUnit.position.set(0, 4.3, 1.5)
      roofUnit.castShadow = true
      g.add(roofUnit)
      const cab = new THREE.Mesh(new THREE.BoxGeometry(2.5, 2.5, 2.7), cabMat)
      cab.position.set(0, 2.1, -7.1)
      cab.castShadow = true
      g.add(cab)
      const wind = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.95, 0.1), windowMat)
      wind.position.set(0, 2.65, -8.42)
      g.add(wind)
      for (const wz of [-8.2, -6.3, -1.4, 0.8, 3.2]) {
        for (const sx of [-1.25, 1.25]) {
          const wh = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.52, 0.34, 14), wheelMat)
          wh.rotation.z = Math.PI / 2
          wh.position.set(sx, 0.52, wz)
          wh.castShadow = true
          g.add(wh)
        }
      }
      scene.add(g)
    })
  }

  /* ================================================================ */
  /* Atmosphere & quality                                             */
  /* ================================================================ */

  /** Lets the environment drive track wetness/reflections owned by the scenery builder. */
  attachScenery(handles: TrackSceneryHandles) {
    this.scenery = handles
    handles.setWetness(this.wetness)
  }

  applyAtmosphere(timeOfDay: string, weather: string) {
    const rainy = weather === 'rain' || weather === 'rainy-sunset'
    const rainySunset = weather === 'rainy-sunset'
    const overcast = weather === 'overcast'
    const mist = weather === 'mist'
    // Rainy Sunset is a complete combined environment regardless of the selected time of day.
    const p = rainySunset ? TIME_PRESETS.sunset : (TIME_PRESETS[timeOfDay] ?? TIME_PRESETS.golden)
    const elev = THREE.MathUtils.degToRad(p.elev - (rainy && !rainySunset ? 0.8 : 0))
    const az = THREE.MathUtils.degToRad(p.az)
    this.sunDir.set(Math.cos(elev) * Math.sin(az), Math.sin(elev), Math.cos(elev) * Math.cos(az)).normalize()

    const u = this.sky.material.uniforms
    u.sunPosition.value.copy(this.sunDir)
    u.turbidity.value = p.turbidity + (overcast ? 2.6 : mist ? 1.6 : rainySunset ? 0.6 : rainy ? 4.4 : 0)
    u.rayleigh.value = p.rayleigh * (overcast ? 0.62 : mist ? 0.8 : rainy && !rainySunset ? 0.56 : 1)
    u.mieCoefficient.value = p.mie * (overcast ? 1.6 : mist ? 2.6 : rainy ? 2.1 : 1)
    u.cloudCoverage.value = clamp(p.clouds + (overcast ? 0.42 : mist ? 0.22 : rainySunset ? 0.34 : rainy ? 0.5 : 0), 0, 1)
    u.cloudDensity.value = clamp(p.clouds + (overcast ? 0.34 : mist ? 0.12 : rainySunset ? 0.36 : rainy ? 0.44 : 0), 0, 1)
    u.cloudElevation.value = rainy ? 0.3 : 0.42

    this.sunLight.color.setHex(p.sun)
    this.sunLight.intensity = p.sunI * (overcast ? 0.62 : mist ? 0.8 : rainySunset ? 0.62 : rainy ? 0.32 : 1)
    this.hemiLight.color.setHex(rainy && !rainySunset ? 0x8f9db3 : overcast ? 0xa3b0c2 : p.hemiSky)
    this.hemiLight.groundColor.setHex(rainy && !rainySunset ? 0x373a42 : rainySunset ? 0x3a2632 : p.hemiGround)
    this.hemiLight.intensity = p.hemiI * (overcast ? 1.08 : rainy ? 1.14 : 1)

    // Storm clouds swap the warm fog for a cool grey-blue haze; the rainy sunset keeps mauve.
    const fogHex = rainySunset ? 0x8f5f7c : rainy ? 0x687380 : p.fog
    this.fogColor.setHex(fogHex)
    const fog = this.scene.fog
    if (fog && 'density' in fog) {
      const fogExp = fog as THREE.FogExp2
      fogExp.color.copy(this.fogColor)
      this.baseFogDensity = p.density * (overcast ? 1.35 : mist ? 2.35 : rainySunset ? 2.0 : rainy ? 2.55 : 1)
      fogExp.density = this.baseFogDensity / this.drawDistance
    }
    if (this.scene.background instanceof THREE.Color) this.scene.background.copy(this.fogColor)
    this.lastPresetExposure = p.exposure + (overcast ? 0.04 : mist ? 0.06 : rainy ? 0.02 : 0)
    this.renderer.toneMappingExposure = this.lastPresetExposure * this.exposureScale
    this.baseEnvIntensity = p.envI * (rainy ? 0.84 : 1)
    this.scene.environmentIntensity = this.baseEnvIntensity * this.reflectionFactor
    this.sunLight.position.copy(this.sunDir).multiplyScalar(170)

    // Sky veil: sunset colour band, or a storm haze layer when raining.
    const veil = rainy && !rainySunset
      ? { horizon: 0x5d6a7a, mid: 0x4e5a6c, top: 0x323b4c, strength: 0.5 }
      : rainySunset
        ? { horizon: 0xff7f52, mid: 0xde5a92, top: 0x51389e, strength: 0.72 }
        : (p.veil ?? { horizon: 0xffffff, mid: 0xffffff, top: 0xffffff, strength: 0 })
    const vu = this.skyVeilMat.uniforms
    ;(vu.uHorizon.value as THREE.Color).setHex(veil.horizon)
    ;(vu.uMid.value as THREE.Color).setHex(veil.mid)
    ;(vu.uTop.value as THREE.Color).setHex(veil.top)
    vu.uStrength.value = veil.strength

    if (this.sunGlare) {
      const mat = this.sunGlare.material
      mat.color.setHex(p.sun)
      const baseGlare = p.sunGlare ?? 0.12
      mat.opacity = baseGlare * (overcast ? 0.2 : mist ? 0.4 : rainy && !rainySunset ? 0.08 : rainySunset ? 0.55 : 1)
      this.sunGlare.visible = !overcast && !mist && !(rainy && !rainySunset)
    }

    // Wet track + rain systems
    this.wetness = rainy ? 1 : 0
    this.rainAmount = rainy ? (rainySunset ? 0.92 : 1) : 0
    this.track.wetness = this.wetness
    this.scenery?.setWetness(this.wetness)
  }

  /** User exposure trim, multiplied on top of the atmosphere's balanced exposure. */
  setExposureScale(scale: number) {
    this.exposureScale = clamp(scale, 0.5, 1.6)
    this.renderer.toneMappingExposure = this.lastPresetExposure * this.exposureScale
  }

  setDrawDistance(factor: number) {
    this.drawDistance = clamp(factor, 0.3, 2)
    const fog = this.scene.fog
    if (fog && 'density' in fog) (fog as THREE.FogExp2).density = this.baseFogDensity / this.drawDistance
  }

  setReflections(level: 'low' | 'high') {
    this.reflectionFactor = level === 'high' ? 1 : 0.6
    this.scene.environmentIntensity = this.baseEnvIntensity * this.reflectionFactor
  }

  setShadowQuality(quality: 'off' | 'low' | 'high') {
    if (this.shadowQuality === quality) return
    const wasOn = this.shadowQuality !== 'off'
    this.shadowQuality = quality
    const on = quality !== 'off'
    this.renderer.shadowMap.enabled = on
    this.sunLight.castShadow = on
    if (on) {
      const size = quality === 'high' ? 2048 : 1024
      if (this.sunLight.shadow.mapSize.x !== size) {
        this.sunLight.shadow.mapSize.set(size, size)
        this.sunLight.shadow.map?.dispose()
        this.sunLight.shadow.map = null
      }
      this.renderer.shadowMap.needsUpdate = true
    }
    // Only toggling shadows on/off changes the shader program. Resizing the map between high and
    // low used to recompile every material in the scene, which caused a visible hitch mid-race.
    if (on !== wasOn) {
      this.scene.traverse((obj) => {
        const mesh = obj as THREE.Mesh
        if (!mesh.isMesh || !mesh.material) return
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
        for (const m of mats) m.needsUpdate = true
      })
    }
  }

  /* ================================================================ */
  /* Per-frame update                                                 */
  /* ================================================================ */

  update(dt: number, elapsed: number, focus: THREE.Vector3, camera: THREE.Camera) {
    this.time += dt
    this.sky.material.uniforms.time.value = this.time * 14
    this.waterNormal.offset.x = (this.waterNormal.offset.x + dt * 0.0042) % 1
    this.waterNormal.offset.y = (this.waterNormal.offset.y + dt * 0.0026) % 1

    // shadow frustum follows the action
    this.sunLight.position.copy(focus).addScaledVector(this.sunDir, 170)
    this.sunLight.target.position.copy(focus)
    this.sunLight.target.updateMatrixWorld()

    // keep the huge sky dome centred on the camera
    this.sky.position.set(camera.position.x, 0, camera.position.z)
    this.skyVeil.position.set(camera.position.x, 0, camera.position.z)
    if (this.sunGlare) this.sunGlare.position.copy(camera.position).addScaledVector(this.sunDir, 2400)
    this.rain?.update(dt, camera, this.rainAmount)
    this.spectators?.update(dt, camera)
    void elapsed
  }
}

/* ------------------------------------------------------------------ */
/* Local helper textures                                               */
/* ------------------------------------------------------------------ */

function makeGarageTexture(teamColor: string) {
  const W = 512
  const H = 256
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const ctx = c.getContext('2d')!
  const g = ctx.createLinearGradient(0, 0, 0, H)
  g.addColorStop(0, '#121720')
  g.addColorStop(0.55, '#161c23')
  g.addColorStop(1, '#25282b')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, W, H)
  // back wall + team colour band
  ctx.fillStyle = 'rgba(255,255,255,0.04)'
  ctx.fillRect(40, 46, W - 80, 128)
  ctx.fillStyle = teamColor
  ctx.globalAlpha = 0.75
  ctx.fillRect(40, 56, W - 80, 10)
  ctx.fillRect(40, 150, W - 80, 6)
  ctx.globalAlpha = 1
  // floor
  const fg = ctx.createLinearGradient(0, 176, 0, H)
  fg.addColorStop(0, '#3a3f45')
  fg.addColorStop(1, '#15171a')
  ctx.fillStyle = fg
  ctx.fillRect(0, 176, W, H - 176)
  // ceiling strip lights
  for (let i = 0; i < 5; i++) {
    const lx = 36 + i * 94
    const lg = ctx.createLinearGradient(0, 16, 0, 42)
    lg.addColorStop(0, 'rgba(255,244,220,0.98)')
    lg.addColorStop(1, 'rgba(255,214,160,0.25)')
    ctx.fillStyle = lg
    ctx.fillRect(lx, 18, 70, 10)
    ctx.fillStyle = 'rgba(255,228,190,0.11)'
    ctx.beginPath()
    ctx.moveTo(lx, 30)
    ctx.lineTo(lx + 70, 30)
    ctx.lineTo(lx + 110, 178)
    ctx.lineTo(lx - 40, 178)
    ctx.closePath()
    ctx.fill()
  }
  // tool chests and tyre silhouettes
  ctx.fillStyle = '#1d2228'
  for (let i = 0; i < 4; i++) {
    const x = 32 + i * 122
    ctx.fillRect(x, 150, 70, 28)
    ctx.fillStyle = teamColor
    ctx.globalAlpha = 0.55
    ctx.fillRect(x + 4, 154, 62, 3)
    ctx.globalAlpha = 1
    ctx.fillStyle = '#1d2228'
  }
  ctx.fillStyle = '#0d0f11'
  for (let i = 0; i < 3; i++) {
    ctx.beginPath()
    ctx.arc(W - 90, 144 - i * 14, 23, 0, Math.PI * 2)
    ctx.fill()
  }
  // side pillars
  ctx.fillStyle = '#0b0d10'
  ctx.fillRect(0, 0, 22, H)
  ctx.fillRect(W - 22, 0, 22, H)
  // subtle vignette
  const vg = ctx.createRadialGradient(W / 2, H / 2, 60, W / 2, H / 2, 340)
  vg.addColorStop(0, 'rgba(0,0,0,0)')
  vg.addColorStop(1, 'rgba(0,0,0,0.42)')
  ctx.fillStyle = vg
  ctx.fillRect(0, 0, W, H)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}
