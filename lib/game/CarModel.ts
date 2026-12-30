import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { DriverConfig } from './config'
import { CAR_BODIES, archLift, sampleStation, superPoint, type CarBodySpec, type WheelStyleId } from './carStyles'
import { makeCarbonTexture, makeNumberTexture } from './textures'

/* ------------------------------------------------------------------ */
/* Geometry helpers                                                    */
/* ------------------------------------------------------------------ */

function canopyPoint(spec: CarBodySpec, z: number, theta: number, offset = 0): THREE.Vector3 {
  const [hw, top, bottom] = sampleStation(spec.canopy, z)
  const cy = (top + bottom) / 2
  const ry = (top - bottom) / 2
  const c = Math.cos(theta)
  const s = Math.sin(theta)
  const n = spec.canopyN
  return new THREE.Vector3(
    (hw + offset) * Math.sign(c) * Math.abs(c) ** (2 / n),
    cy + (ry + offset) * Math.sign(s) * Math.abs(s) ** (2 / n),
    z,
  )
}

function buildBodyGeometry(spec: CarBodySpec) {
  const Z_STEPS = 96
  const RAD = 30
  const pos: number[] = []
  const uv: number[] = []
  const idx: number[] = []
  const zMin = spec.body[0][0]
  const zMax = spec.body[spec.body.length - 1][0]
  for (let k = 0; k <= Z_STEPS; k++) {
    const z = zMin + ((zMax - zMin) * k) / Z_STEPS
    const [hw, top, baseBottom] = sampleStation(spec.body, z)
    // Wheel arches lift the sill; never let the section collapse past the fender crown.
    const lift = Math.min(archLift(spec, z), (top - baseBottom) * 0.9)
    const bottom = baseBottom + lift
    for (let r = 0; r < RAD; r++) {
      const theta = (r / RAD) * Math.PI * 2
      const [x, y] = superPoint(hw, top, bottom, theta, spec.n)
      pos.push(x, y, z)
      uv.push(r / RAD, k / Z_STEPS)
    }
  }
  for (let k = 0; k < Z_STEPS; k++) {
    for (let r = 0; r < RAD; r++) {
      const r2 = (r + 1) % RAD
      const a = k * RAD + r
      const b = k * RAD + r2
      const c = (k + 1) * RAD + r
      const d = (k + 1) * RAD + r2
      idx.push(a, b, c, b, d, c)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}

function buildCanopyGeometry(spec: CarBodySpec) {
  const Z_STEPS = 46
  const RAD = 28
  const zMin = spec.canopy[0][0]
  const zMax = spec.canopy[spec.canopy.length - 1][0]
  const pos: number[] = []
  const uv: number[] = []
  const idx: number[] = []
  for (let k = 0; k <= Z_STEPS; k++) {
    const z = zMin + ((zMax - zMin) * k) / Z_STEPS
    const [hw, top, bottom] = sampleStation(spec.canopy, z)
    for (let r = 0; r < RAD; r++) {
      const theta = (r / RAD) * Math.PI * 2
      const [x, y] = superPoint(hw, top, bottom, theta, spec.canopyN)
      pos.push(x, y, z)
      uv.push(r / RAD, k / Z_STEPS)
    }
  }
  for (let k = 0; k < Z_STEPS; k++) {
    for (let r = 0; r < RAD; r++) {
      const r2 = (r + 1) % RAD
      const a = k * RAD + r
      const b = k * RAD + r2
      const c = (k + 1) * RAD + r
      const d = (k + 1) * RAD + r2
      idx.push(a, b, c, b, d, c)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}

/** Painted arc over the greenhouse (roof panel or stripe). */
function buildCanopyArc(
  spec: CarBodySpec,
  z0: number,
  z1: number,
  thetaFn: (z: number) => [number, number],
  offset: number,
  cols = 10,
) {
  const steps = Math.max(8, Math.round((z1 - z0) / 0.055))
  const pos: number[] = []
  const idx: number[] = []
  const n = spec.canopyN
  for (let k = 0; k <= steps; k++) {
    const z = z0 + ((z1 - z0) * k) / steps
    const [hw, top, bottom] = sampleStation(spec.canopy, z)
    const cy = (top + bottom) / 2
    const ry = (top - bottom) / 2
    const [th0, th1] = thetaFn(z)
    for (let c = 0; c <= cols; c++) {
      const theta = th0 + ((th1 - th0) * c) / cols
      const co = Math.cos(theta)
      const si = Math.sin(theta)
      const x = (hw + offset) * Math.sign(co) * Math.abs(co) ** (2 / n)
      const y = cy + (ry + offset) * Math.sign(si) * Math.abs(si) ** (2 / n)
      pos.push(x, y, z)
    }
  }
  const row = cols + 1
  for (let k = 0; k < steps; k++) {
    for (let c = 0; c < cols; c++) {
      const a = k * row + c
      const b = k * row + c + 1
      const d = (k + 1) * row + c
      const e = (k + 1) * row + c + 1
      idx.push(a, b, d, b, e, d)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}

/** Racing stripes laid over the hood and rear deck, following each body's crown line. */
function buildBodyStripe(spec: CarBodySpec, xCenters: number[], width: number) {
  const pos: number[] = []
  const idx: number[] = []
  const nose = spec.body[spec.body.length - 1][0]
  const tail = spec.body[0][0]
  const cFront = spec.canopy[spec.canopy.length - 1][0]
  const cRear = spec.canopy[0][0]
  const ranges: [number, number][] = [
    [cFront + 0.04, nose - 0.06],
    [tail + 0.06, cRear - 0.03],
  ]
  const addStrip = (x0: number, x1: number, zA: number, zB: number) => {
    if (zB - zA < 0.1) return
    const steps = Math.ceil((zB - zA) / 0.07)
    const base = pos.length / 3
    for (let k = 0; k <= steps; k++) {
      const z = zA + ((zB - zA) * k) / steps
      const [hw, top] = sampleStation(spec.body, z)
      for (const x of [x0, x1]) {
        const drop = 0.2 * (x / Math.max(0.3, hw)) ** 2
        pos.push(x, top + 0.011 - drop, z)
      }
    }
    for (let k = 0; k < steps; k++) {
      const a = base + k * 2
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
    }
  }
  for (const [zA, zB] of ranges) {
    for (const xc of xCenters) addStrip(xc - width / 2, xc + width / 2, zA, zB)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}

/* ------------------------------------------------------------------ */
/* Wheels                                                              */
/* ------------------------------------------------------------------ */

interface WheelParts {
  tire: THREE.BufferGeometry
  rim: THREE.BufferGeometry
  disc: THREE.BufferGeometry
}

const wheelCache = new Map<string, WheelParts>()

function spokeGeo(xFace: number, angle: number, length: number, thick: number, tang: number, hub = 0.048) {
  const g = new THREE.BoxGeometry(thick, length, tang)
  g.translate(xFace, hub + length / 2, 0)
  g.rotateX(angle)
  return g
}

function buildRim(style: WheelStyleId, R: number, W: number): THREE.BufferGeometry {
  const rimR = R * 0.66
  const faceX = W * 0.72
  const parts: THREE.BufferGeometry[] = []
  const inner = (g: THREE.BufferGeometry) => {
    g.rotateZ(Math.PI / 2)
    return g
  }

  // outer lips and barrel on both faces so the rim reads from either side
  for (const sx of [-1, 1]) {
    const lip = new THREE.TorusGeometry(rimR, rimR * 0.058, 6, 32)
    lip.rotateY(Math.PI / 2)
    lip.translate(sx * faceX, 0, 0)
    parts.push(lip)
  }
  const barrel = new THREE.CylinderGeometry(rimR * 0.985, rimR * 0.985, W * 1.48, 28, 1, true)
  parts.push(inner(barrel))

  const hub = new THREE.CylinderGeometry(rimR * 0.26, rimR * 0.26, W * 1.52, 18)
  parts.push(inner(hub))
  for (const sx of [-1, 1]) {
    const cap = new THREE.CylinderGeometry(rimR * 0.34, rimR * 0.3, 0.028, 18)
    cap.translate(0, 0, 0)
    cap.rotateZ(Math.PI / 2)
    cap.translate(sx * faceX * 1.02, 0, 0)
    parts.push(cap)
    // wheel nuts
    for (let l = 0; l < 5; l++) {
      const a = (l / 5) * Math.PI * 2 + 0.3
      const nut = new THREE.CylinderGeometry(rimR * 0.055, rimR * 0.055, 0.03, 6)
      nut.rotateZ(Math.PI / 2)
      nut.translate(sx * (faceX * 1.02 + 0.02), Math.sin(a) * rimR * 0.175, Math.cos(a) * rimR * 0.175)
      parts.push(nut)
    }
  }

  const spokeLen = rimR * 0.96
  for (const sx of [-1, 1]) {
    const x = sx * faceX
    if (style === 'twin5') {
      for (let k = 0; k < 5; k++) {
        for (const off of [-0.11, 0.11]) parts.push(spokeGeo(x, (k / 5) * Math.PI * 2 + off, spokeLen, 0.018, rimR * 0.14))
      }
    } else if (style === 'mesh') {
      for (let k = 0; k < 10; k++) {
        const a = (k / 10) * Math.PI * 2
        parts.push(spokeGeo(x - sx * (k % 2 ? 0.012 : 0), a, spokeLen, 0.012, rimR * 0.1))
      }
      // cross ties to suggest a woven mesh
      for (let k = 0; k < 5; k++) {
        const tie = new THREE.TorusGeometry(rimR * 0.58, rimR * 0.035, 5, 20, Math.PI * 0.5)
        tie.rotateY(Math.PI / 2)
        tie.rotateX((k / 5) * Math.PI * 2)
        tie.translate(sx * faceX * 1.04, 0, 0)
        parts.push(tie)
      }
    } else if (style === 'star') {
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2
        parts.push(spokeGeo(x, a, spokeLen * 0.55, 0.026, rimR * 0.2))
        parts.push(spokeGeo(x, a, spokeLen * 0.64, 0.024, rimR * 0.34, hub + spokeLen * 0.36))
      }
    } else if (style === 'aero') {
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2
        const blade = new THREE.BoxGeometry(0.02, spokeLen * 0.86, rimR * 0.74)
        blade.translate(x * 1.04, hub + spokeLen * 0.5, 0)
        blade.rotateX(a)
        parts.push(blade)
      }
      // polished outer ring framing the turbine face
      const ring = new THREE.TorusGeometry(rimR * 0.9, rimR * 0.03, 5, 32)
      ring.rotateY(Math.PI / 2)
      ring.translate(sx * faceX * 1.1, 0, 0)
      parts.push(ring)
    } else if (style === 'classic') {
      const dish = sx * faceX * 0.34
      for (let k = 0; k < 24; k++) {
        parts.push(spokeGeo(dish, (k / 24) * Math.PI * 2, rimR * 0.82, 0.01, rimR * 0.05, rimR * 0.16))
      }
      const ring = new THREE.TorusGeometry(rimR * 0.9, rimR * 0.05, 6, 30)
      ring.rotateY(Math.PI / 2)
      ring.translate(sx * faceX * 0.46, 0, 0)
      parts.push(ring)
    } else {
      // split10
      for (let k = 0; k < 10; k++) {
        parts.push(spokeGeo(x, (k / 10) * Math.PI * 2, spokeLen, 0.018, rimR * 0.11))
      }
    }
  }
  return mergeGeometries(parts, false)!
}

function getWheelParts(style: WheelStyleId, R: number, W: number): WheelParts {
  const key = `${style}:${R.toFixed(3)}:${W.toFixed(3)}`
  const hit = wheelCache.get(key)
  if (hit) return hit
  // Tyre profile parameterised by radius and section width (half-width W).
  const base: [number, number][] = [
    [0.236, -0.146],
    [0.288, -0.16],
    [0.332, -0.152],
    [0.354, -0.116],
    [0.36, -0.06],
    [0.36, 0.06],
    [0.354, 0.116],
    [0.332, 0.152],
    [0.288, 0.16],
    [0.236, 0.146],
  ]
  const profile = base.map(([r, a]) => new THREE.Vector2((r / 0.36) * R, (a / 0.16) * W))
  const tire = new THREE.LatheGeometry(profile, 44)
  tire.rotateZ(-Math.PI / 2)
  const disc = new THREE.CylinderGeometry(R * 0.5, R * 0.5, 0.032, 30)
  disc.rotateZ(Math.PI / 2)
  const parts: WheelParts = { tire, rim: buildRim(style, R, W), disc }
  wheelCache.set(key, parts)
  return parts
}

/* ------------------------------------------------------------------ */
/* Body geometry cache                                                 */
/* ------------------------------------------------------------------ */

interface BodyGeo {
  body: THREE.BufferGeometry
  canopy: THREE.BufferGeometry
  roof: THREE.BufferGeometry
}

const geoCache = new Map<string, BodyGeo>()

function getBodyGeo(spec: CarBodySpec): BodyGeo {
  const hit = geoCache.get(spec.id)
  if (hit) return hit
  const cRear = spec.canopy[0][0]
  const cLen = spec.canopy[spec.canopy.length - 1][0] - cRear
  const roof = buildCanopyArc(
    spec,
    cRear + cLen * 0.14,
    cRear + cLen * 0.63,
    () => [Math.PI * 0.28, Math.PI * 0.72],
    0.011,
    14,
  )
  const g: BodyGeo = { body: buildBodyGeometry(spec), canopy: buildCanopyGeometry(spec), roof }
  geoCache.set(spec.id, g)
  return g
}

let shared: { carbon: THREE.Texture; blob: THREE.Texture } | null = null

function makeBlobTexture() {
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const ctx = c.getContext('2d')!
  const g = ctx.createRadialGradient(64, 64, 6, 64, 64, 62)
  g.addColorStop(0, 'rgba(0,0,0,0.82)')
  g.addColorStop(0.45, 'rgba(0,0,0,0.55)')
  g.addColorStop(0.8, 'rgba(0,0,0,0.12)')
  g.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 128, 128)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function getShared() {
  if (!shared) shared = { carbon: makeCarbonTexture(), blob: makeBlobTexture() }
  return shared
}

/* ------------------------------------------------------------------ */
/* Cockpit instrument cluster                                          */
/* ------------------------------------------------------------------ */

interface Cluster {
  texture: THREE.CanvasTexture
  update: (kmh: number, rpm: number, gear: number) => void
}

function createCluster(accent: string): Cluster {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 128
  const ctx = canvas.getContext('2d')!
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  let last = ''
  let lastDraw = 0
  const update = (kmh: number, rpm: number, gear: number) => {
    const now = performance.now()
    const speed = Math.round(Math.abs(kmh))
    const r = Math.round(rpm / 50) * 50
    const key = `${speed}:${r}:${gear}`
    if (key === last && now - lastDraw < 400) return
    if (now - lastDraw < 70) return
    last = key
    lastDraw = now
    ctx.fillStyle = '#04060a'
    ctx.fillRect(0, 0, 256, 128)
    // rpm bar
    const rpmNorm = Math.min(1, Math.max(0, (rpm - 800) / 7600))
    ctx.fillStyle = '#14202b'
    ctx.fillRect(16, 100, 224, 10)
    const segs = 28
    for (let i = 0; i < segs; i++) {
      const lit = i / segs < rpmNorm
      if (!lit) continue
      ctx.fillStyle = i / segs > 0.85 ? '#ff3b26' : accent
      ctx.fillRect(17 + (i * 222) / segs, 101, 222 / segs - 2, 8)
    }
    // speed
    ctx.fillStyle = '#eef4f8'
    ctx.font = '700 62px "Arial Narrow", Arial, sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(String(speed), 128, 56)
    ctx.font = '600 13px Arial, sans-serif'
    ctx.fillStyle = '#7f95a6'
    ctx.fillText('KM/H', 128, 88)
    // gear
    ctx.font = '700 34px Arial, sans-serif'
    ctx.fillStyle = accent
    ctx.fillText(String(gear), 222, 50)
    ctx.font = '600 10px Arial, sans-serif'
    ctx.fillStyle = '#7f95a6'
    ctx.fillText('GEAR', 222, 76)
    ctx.fillStyle = '#7f95a6'
    ctx.font = '600 10px Arial, sans-serif'
    ctx.fillText('APEX', 38, 50)
    texture.needsUpdate = true
  }
  update(0, 900, 1)
  return { texture, update }
}

/* ------------------------------------------------------------------ */
/* Car visual                                                          */
/* ------------------------------------------------------------------ */

export interface WheelVisual {
  root: THREE.Group
  spin: THREE.Group
  radius: number
  front: boolean
  side: number
  localX: number
  localZ: number
}

export interface CarVisual {
  root: THREE.Group
  lean: THREE.Group
  wheels: WheelVisual[]
  /** Glossy paint, glass and metal materials that receive the live reflection probe. */
  reflective: THREE.MeshStandardMaterial[]
  brakeMat: THREE.MeshStandardMaterial
  numberMat: THREE.MeshStandardMaterial
  /** Driver eye point in car-local space, used by the cockpit camera. */
  cockpitEye: THREE.Vector3
  /** Bonnet-mounted camera point. */
  hoodEye: THREE.Vector3
  /** Front bumper camera point. */
  bumperEye: THREE.Vector3
  setSteer: (steerRad: number) => void
  setBrake: (amount: number) => void
  /** LED headlight emissive intensity — 0 is off, 1.35 is the resting race value. */
  setHeadlights: (intensity: number) => void
  spinWheels: (deltaDistance: number, lock: number) => void
  /** Live dashboard readout for the in-car cluster. */
  updateCluster: (kmh: number, rpm: number, gear: number) => void
}

export interface CarVisualOptions {
  /** `lite` trims the cabin to the dash and seat shells for AI traffic. */
  detail?: 'full' | 'lite'
}

function mesh(geo: THREE.BufferGeometry, mat: THREE.Material, cast = true, receive = false) {
  const m = new THREE.Mesh(geo, mat)
  m.castShadow = cast
  m.receiveShadow = receive
  return m
}

function box(w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number, cast = true) {
  const m = mesh(new THREE.BoxGeometry(w, h, d), mat, cast)
  m.position.set(x, y, z)
  return m
}

function tubeFromPoints(points: THREE.Vector3[], radius: number, mat: THREE.Material, seg = 16) {
  const curve = new THREE.CatmullRomCurve3(points)
  const geo = new THREE.TubeGeometry(curve, seg, radius, 7, false)
  return mesh(geo, mat, true)
}

export function createCarVisual(config: DriverConfig, anisotropy = 4, opts?: CarVisualOptions): CarVisual {
  const livery = config.livery
  const spec = CAR_BODIES[livery.body ?? 'coupe'] ?? CAR_BODIES.coupe
  const geo = getBodyGeo(spec)
  const sharedTex = getShared()
  const detail = opts?.detail ?? 'full'
  const root = new THREE.Group()
  root.name = `car-${config.id}`
  const lean = new THREE.Group()
  root.add(lean)

  const nose = spec.body[spec.body.length - 1][0]
  const tail = spec.body[0][0]
  const cRear = spec.canopy[0][0]
  const cFront = spec.canopy[spec.canopy.length - 1][0]
  const cLen = cFront - cRear
  const topAt = (z: number) => sampleStation(spec.body, z)[1]
  const bottomAt = (z: number) => sampleStation(spec.body, z)[2]
  const hwAt = (z: number) => sampleStation(spec.body, z)[0]
  const bodyScale = hwAt((spec.wheel.frontZ + spec.wheel.rearZ) / 2) / 0.87
  const accentHex = '#' + new THREE.Color(livery.accent).getHexString()

  /* ---------- materials ---------- */
  const paint = new THREE.MeshPhysicalMaterial({
    color: livery.primary,
    metalness: livery.metallic,
    roughness: livery.roughness,
    clearcoat: 1,
    clearcoatRoughness: 0.028,
    ior: 1.5,
    specularIntensity: 1,
    envMapIntensity: 1.2,
  })
  const stripePaint = new THREE.MeshPhysicalMaterial({
    color: livery.stripeColor,
    metalness: 0.4,
    roughness: 0.24,
    clearcoat: 1,
    clearcoatRoughness: 0.035,
    ior: 1.5,
    envMapIntensity: 1.15,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  })
  const accentPaint = new THREE.MeshPhysicalMaterial({
    color: livery.accent,
    metalness: 0.45,
    roughness: 0.26,
    clearcoat: 1,
    clearcoatRoughness: 0.035,
    ior: 1.5,
    envMapIntensity: 1.12,
  })
  const carbon = new THREE.MeshStandardMaterial({
    map: sharedTex.carbon,
    color: 0xdfe2e6,
    metalness: 0.38,
    roughness: 0.36,
    envMapIntensity: 1.0,
  })
  const carbonMatte = new THREE.MeshStandardMaterial({
    map: sharedTex.carbon,
    color: 0x8a8f96,
    metalness: 0.22,
    roughness: 0.55,
    envMapIntensity: 0.7,
  })
  // Transparent greenhouse: enough tint to read as automotive glass, clear enough
  // to see the new cabin through it. Front-side only so the cockpit camera can see out.
  const glass = new THREE.MeshPhysicalMaterial({
    color: livery.tint ?? 0x1a2530,
    metalness: 0.0,
    roughness: 0.045,
    clearcoat: 1,
    clearcoatRoughness: 0.02,
    ior: 1.52,
    reflectivity: 0.9,
    envMapIntensity: 1.7,
    transparent: true,
    opacity: livery.tintOpacity ?? 0.34,
    depthWrite: false,
    side: THREE.FrontSide,
  })
  const darkMatte = new THREE.MeshStandardMaterial({ color: 0x0a0b0d, roughness: 0.82, metalness: 0.15 })
  const darkMetal = new THREE.MeshStandardMaterial({ color: 0x2d3034, roughness: 0.28, metalness: 0.9, envMapIntensity: 1.2 })
  const chrome = new THREE.MeshStandardMaterial({ color: 0xdfe3e6, roughness: 0.09, metalness: 1, envMapIntensity: 1.7 })
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x0b0b0c, roughness: 0.9, metalness: 0.0 })
  const rimMat = new THREE.MeshStandardMaterial({
    color: livery.alloy,
    metalness: 0.96,
    roughness: livery.wheel === 'classic' ? 0.12 : 0.21,
    envMapIntensity: 1.45,
  })
  const discMat = new THREE.MeshStandardMaterial({ color: 0x6b6f75, metalness: 0.92, roughness: 0.34, envMapIntensity: 1.0 })
  const caliperMat = new THREE.MeshStandardMaterial({
    color: livery.caliper,
    metalness: 0.55,
    roughness: 0.32,
    envMapIntensity: 1.0,
  })
  const headMat = new THREE.MeshStandardMaterial({
    color: 0xfff6e6,
    emissive: 0xffedc9,
    emissiveIntensity: 1.35,
    roughness: 0.22,
    metalness: 0.1,
  })
  const brakeMat = new THREE.MeshStandardMaterial({
    color: 0x3a0404,
    emissive: 0xff150c,
    emissiveIntensity: 0.95,
    roughness: 0.28,
    metalness: 0.15,
  })
  const reverseMat = new THREE.MeshStandardMaterial({ color: 0xd8dde2, emissive: 0xdfe8f2, emissiveIntensity: 0.25, roughness: 0.3 })
  const leather = new THREE.MeshStandardMaterial({
    color: livery.interior ?? 0x17181b,
    roughness: 0.62,
    metalness: 0.06,
    envMapIntensity: 0.5,
  })
  const alcantara = new THREE.MeshStandardMaterial({ color: 0x101114, roughness: 0.92, metalness: 0.02 })
  const cluster = createCluster(accentHex)
  const screenMat = new THREE.MeshBasicMaterial({ map: cluster.texture, toneMapped: false })
  const ambientMat = new THREE.MeshBasicMaterial({ color: livery.accent, toneMapped: false })

  /* ---------- main body shell ---------- */
  lean.add(mesh(geo.body, paint))

  /* ---------- greenhouse ---------- */
  const canopy = mesh(geo.canopy, glass, true, false)
  canopy.renderOrder = 3
  lean.add(canopy)
  lean.add(mesh(geo.roof, paint))

  // pillars
  for (const side of [-1, 1]) {
    const A: THREE.Vector3[] = []
    for (const f of [0.68, 0.78, 0.88, 0.97]) {
      A.push(canopyPoint(spec, cRear + cLen * f, side > 0 ? Math.PI * 0.265 : Math.PI * 0.735, 0.014))
    }
    lean.add(tubeFromPoints(A, 0.026 * Math.min(1.2, 0.75 + bodyScale * 0.25), paint, 12))

    // C-pillar sweeping into the rear deck
    const cTop = canopyPoint(spec, cRear + cLen * 0.08, side > 0 ? Math.PI * 0.3 : Math.PI * 0.7, 0.014)
    const C: THREE.Vector3[] = [
      cTop,
      new THREE.Vector3(side * hwAt(cRear - 0.12) * 0.66, topAt(cRear - 0.12) + 0.055, cRear - 0.12),
      new THREE.Vector3(side * hwAt(cRear - 0.34) * 0.74, topAt(cRear - 0.34) + 0.012, cRear - 0.34),
      new THREE.Vector3(side * hwAt(cRear - 0.52) * 0.8, topAt(cRear - 0.52) + 0.006, cRear - 0.52),
    ]
    lean.add(tubeFromPoints(C, 0.03, paint, 14))

    // roof rail
    const R: THREE.Vector3[] = []
    for (const f of [0.14, 0.26, 0.38, 0.5, 0.6]) {
      R.push(canopyPoint(spec, cRear + cLen * f, side > 0 ? Math.PI * 0.288 : Math.PI * 0.712, 0.016))
    }
    lean.add(tubeFromPoints(R, 0.021, paint, 16))
  }

  /* ---------- livery stripes ---------- */
  if (livery.stripes !== 'none') {
    const centers = livery.stripes === 'twin' ? [-0.17, 0.17] : [0]
    const width = livery.stripes === 'twin' ? 0.125 : 0.3
    lean.add(mesh(buildBodyStripe(spec, centers, width), stripePaint, false))
    const roofZ0 = cRear + cLen * 0.15
    const roofZ1 = cRear + cLen * 0.76
    if (livery.stripes === 'twin') {
      for (const s of [-1, 1]) {
        const g = buildCanopyArc(
          spec,
          roofZ0,
          roofZ1,
          () => {
            const band: [number, number] = [Math.PI / 2 - 0.185, Math.PI / 2 - 0.065]
            return s > 0 ? band : [Math.PI - band[0], Math.PI - band[1]]
          },
          0.024,
          3,
        )
        lean.add(mesh(g, stripePaint, false))
      }
    } else {
      const g = buildCanopyArc(spec, roofZ0, roofZ1, () => [Math.PI / 2 - 0.235, Math.PI / 2 + 0.235], 0.024, 6)
      lean.add(mesh(g, stripePaint, false))
    }
  }

  /* ---------- front aero ---------- */
  const noseHw = hwAt(nose)
  if (spec.id !== 'classic') {
    const planScale = Math.max(0.75, (noseHw * 1.75) / 0.9)
    const shape = new THREE.Shape()
    shape.moveTo(-0.84 * planScale, -0.35)
    shape.lineTo(-0.95 * planScale, 0.16)
    shape.quadraticCurveTo(-0.97 * planScale, 0.46, -0.78 * planScale, 0.56)
    shape.lineTo(-0.5 * planScale, 0.62)
    shape.lineTo(0.5 * planScale, 0.62)
    shape.lineTo(0.78 * planScale, 0.56)
    shape.quadraticCurveTo(0.97 * planScale, 0.46, 0.95 * planScale, 0.16)
    shape.lineTo(0.84 * planScale, -0.35)
    shape.closePath()
    const sg = new THREE.ExtrudeGeometry(shape, {
      depth: 0.03,
      bevelEnabled: true,
      bevelThickness: 0.011,
      bevelSize: 0.011,
      bevelSegments: 2,
      curveSegments: 10,
    })
    sg.rotateX(Math.PI / 2)
    const splitter = mesh(sg, carbon, true)
    splitter.position.set(0, Math.max(0.1, bottomAt(nose) - 0.16), nose - 0.46 * planScale)
    lean.add(splitter)
    lean.add(box(1.1 * planScale, 0.014, 0.035, accentPaint, 0, Math.max(0.1, bottomAt(nose) - 0.16), nose + 0.14 * planScale, false))
  }

  // canards on the track-focused bodies
  if (spec.id === 'gt' || spec.id === 'prototype' || spec.id === 'hyper' || spec.id === 'jdm') {
    for (const side of [-1, 1]) {
      const cz = nose - 0.28
      const cy = (topAt(cz) + bottomAt(cz)) / 2 - 0.09
      const canard = box(0.28, 0.016, 0.15, carbon, side * (hwAt(cz) + 0.02), cy, cz)
      canard.rotation.set(0.1, side * -0.52, side * 0.3)
      lean.add(canard)
      const canard2 = box(0.22, 0.014, 0.13, carbon, side * (hwAt(cz - 0.12) + 0.02), cy - 0.085, cz - 0.12)
      canard2.rotation.set(0.1, side * -0.52, side * 0.32)
      lean.add(canard2)
    }
  }

  // side skirts + end fins
  {
    const skirtZ0 = spec.wheel.rearZ + 0.44
    const skirtZ1 = spec.wheel.frontZ - 0.44
    const skirtMid = (skirtZ0 + skirtZ1) / 2
    const skirtLen = Math.max(0.8, skirtZ1 - skirtZ0)
    for (const side of [-1, 1]) {
      const sx = hwAt(skirtMid) * 0.985
      lean.add(box(0.07, 0.06, skirtLen, carbon, side * sx, 0.132, skirtMid))
      const finF = box(0.08, 0.14, 0.24, carbon, side * sx, 0.165, skirtZ1 - 0.1)
      finF.rotation.x = 0.18
      lean.add(finF)
      const finR = box(0.08, 0.15, 0.28, carbon, side * sx, 0.175, skirtZ0 + 0.1)
      finR.rotation.x = -0.2
      lean.add(finR)
    }
  }

  /* ---------- nose: grille, intakes, headlights ---------- */
  const hlZ = cFront + (nose - cFront) * 0.62
  const hlSlope = Math.atan2(topAt(hlZ + 0.12) - topAt(hlZ - 0.12), 0.24)
  const noseTilt = new THREE.Group()
  noseTilt.position.set(0, topAt(hlZ), hlZ)
  noseTilt.rotation.x = -hlSlope
  lean.add(noseTilt)

  if (spec.grille) {
    const gz = nose - 0.03
    const [ghw, gtop, gbot] = sampleStation(spec.body, nose)
    const gy = (gtop + gbot) / 2
    const grille = box(ghw * 1.7, Math.max(0.12, (gtop - gbot) * 0.9), 0.07, darkMatte, 0, gy, gz, false)
    grille.rotation.x = -Math.atan2(topAt(nose) - topAt(nose - 0.2), 0.2) * 0.6
    lean.add(grille)
    for (const side of [-1, 1]) {
      const iz = nose - 0.16
      const intake = box(0.34 * bodyScale, 0.2, 0.08, darkMatte, side * hwAt(iz) * 0.66, (topAt(iz) + bottomAt(iz)) / 2, iz, false)
      intake.rotation.set(-0.12, side * 0.42, side * 0.1)
      lean.add(intake)
      const strake = box(0.28 * bodyScale, 0.016, 0.03, accentPaint, side * hwAt(iz) * 0.64, (topAt(iz) + bottomAt(iz)) / 2 + 0.07, iz + 0.02, false)
      strake.rotation.set(-0.12, side * 0.42, 0)
      lean.add(strake)
    }
  }

  // headlights — each model gets its own signature
  {
    const hw = hwAt(hlZ)
    const xOuter = hw * 0.63
    for (const side of [-1, 1]) {
      if (spec.head === 'round') {
        const housing = mesh(new THREE.CylinderGeometry(0.108, 0.108, 0.09, 20), darkMatte, false)
        housing.rotation.x = Math.PI / 2
        housing.position.set(side * xOuter, -0.13, 0.02)
        noseTilt.add(housing)
        const lens = mesh(new THREE.CylinderGeometry(0.088, 0.088, 0.1, 20), headMat, false)
        lens.rotation.x = Math.PI / 2
        lens.position.set(side * xOuter, -0.13, 0.035)
        noseTilt.add(lens)
        if (spec.id === 'classic') {
          const chromeRim = mesh(new THREE.TorusGeometry(0.098, 0.014, 8, 22), chrome, false)
          chromeRim.position.set(side * xOuter, -0.13, 0.085)
          noseTilt.add(chromeRim)
          // second inboard lamp
          const lens2 = mesh(new THREE.CylinderGeometry(0.062, 0.062, 0.09, 18), headMat, false)
          lens2.rotation.x = Math.PI / 2
          lens2.position.set(side * (xOuter - 0.21), -0.13, 0.02)
          noseTilt.add(lens2)
        }
      } else if (spec.head === 'quad') {
        for (const off of [-0.1, 0.12]) {
          const housing = box(0.17, 0.1, 0.09, darkMatte, side * (xOuter + off), -0.12, 0.015, false)
          noseTilt.add(housing)
          const lens = box(0.13, 0.062, 0.07, headMat, side * (xOuter + off), -0.12, 0.045, false)
          noseTilt.add(lens)
        }
      } else if (spec.head === 'bar') {
        noseTilt.add(box(0.3, 0.03, 0.05, headMat, side * xOuter, -0.11, 0.03, false))
        noseTilt.add(box(0.06, 0.1, 0.05, headMat, side * (xOuter + 0.11), -0.125, 0.025, false))
      } else if (spec.head === 'cslash') {
        const slash = box(0.05, 0.2, 0.05, headMat, side * xOuter, -0.13, 0.03, false)
        slash.rotation.z = side * 0.42
        noseTilt.add(slash)
        const slash2 = box(0.035, 0.12, 0.05, headMat, side * (xOuter - 0.1), -0.13, 0.03, false)
        slash2.rotation.z = side * 0.42
        noseTilt.add(slash2)
        noseTilt.add(box(0.2, 0.11, 0.08, darkMatte, side * xOuter, -0.12, 0.0, false))
      } else {
        // blade — slim LED unit with a vertical DRL signature
        noseTilt.add(box(0.34, 0.1, 0.11, darkMatte, side * xOuter, -0.12, 0.005, false))
        noseTilt.add(box(0.29, 0.034, 0.05, headMat, side * (xOuter + 0.01), -0.11, 0.05, false))
        noseTilt.add(box(0.032, 0.095, 0.05, headMat, side * (xOuter + 0.145), -0.13, 0.035, false))
      }
      // amber indicator strip on every car
      noseTilt.add(box(0.04, 0.022, 0.04, accentPaint, side * (xOuter - 0.15), -0.085, 0.04, false))
    }
    if (spec.id === 'ev') {
      // full-width light bar and closed nose panel
      noseTilt.add(box(hwAt(hlZ) * 1.72, 0.032, 0.05, headMat, 0, -0.11, 0.03, false))
      noseTilt.add(box(hwAt(nose) * 1.5, 0.12, 0.05, darkMatte, 0, (topAt(nose) + bottomAt(nose)) / 2 - topAt(hlZ), (nose - hlZ) * 0.9, false))
    }
  }

  // hood vents / scoop
  if (spec.hoodVents) {
    const vz = cFront + (nose - cFront) * 0.36
    if (spec.id === 'muscle') {
      const scoop = box(0.44, 0.075, 0.62, paint, 0, 0, 0)
      const scoopZ = (vz - hlZ) * 0.9
      scoop.position.set(0, topAt(vz) - topAt(hlZ) + 0.05, scoopZ)
      noseTilt.add(scoop)
      const mouth = box(0.36, 0.05, 0.06, darkMatte, 0, topAt(vz) - topAt(hlZ) + 0.055, scoopZ + 0.3, false)
      noseTilt.add(mouth)
    } else {
      for (const side of [-1, 1]) {
        const g = box(0.2 * bodyScale, 0.014, 0.3, darkMatte, side * hwAt(vz) * 0.35, topAt(vz) - topAt(hlZ) + 0.012, (vz - hlZ) * 0.9, false)
        g.rotation.y = side * 0.08
        noseTilt.add(g)
      }
    }
  }
  if (spec.id === 'classic') {
    // chrome bumpers front and rear
    const fb = box(hwAt(nose - 0.1) * 1.9, 0.07, 0.09, chrome, 0, bottomAt(nose - 0.1) + 0.06, nose - 0.06)
    lean.add(fb)
    const rb = box(hwAt(tail + 0.1) * 1.9, 0.07, 0.09, chrome, 0, bottomAt(tail + 0.1) + 0.06, tail + 0.07)
    lean.add(rb)
  }

  /* ---------- flanks ---------- */
  // side intakes behind the door (cooling) on every body
  {
    const iz = cRear + (tail - cRear) * 0.32
    const ihw = hwAt(iz)
    for (const side of [-1, 1]) {
      const midY = (topAt(iz) + bottomAt(iz)) / 2
      const intake = box(0.035, 0.19, 0.44, darkMatte, side * (ihw + 0.005), midY + 0.03, iz, false)
      intake.rotation.y = side * -0.08
      lean.add(intake)
      const scoop = box(0.06, 0.032, 0.5, spec.louvres ? paint : carbon, side * (ihw + 0.03), midY + 0.14, iz, false)
      scoop.rotation.z = side * -0.25
      lean.add(scoop)
      const vane = box(0.028, 0.13, 0.028, accentPaint, side * (ihw + 0.03), midY + 0.04, iz + 0.2, false)
      lean.add(vane)
    }
  }

  // mirrors mounted on the canopy shoulder
  {
    const mz = cRear + cLen * 0.79
    const [mhw, mtop, mbot] = sampleStation(spec.canopy, mz)
    const my = (mtop + mbot) / 2 + 0.07
    for (const side of [-1, 1]) {
      const stalk = box(0.16, 0.024, 0.04, carbonMatte, side * (mhw + 0.07), my - 0.03, mz, false)
      stalk.rotation.z = side * 0.25
      lean.add(stalk)
      const housing = mesh(new THREE.SphereGeometry(0.082, 16, 12), paint, true)
      housing.scale.set(1.35, 0.62, 0.9)
      housing.position.set(side * (mhw + 0.19), my, mz - 0.01)
      lean.add(housing)
      const mirrorGlass = mesh(new THREE.CircleGeometry(0.058, 14), darkMetal, false)
      mirrorGlass.scale.set(0.7, 0.95, 1)
      mirrorGlass.position.set(side * (mhw + 0.18), my, mz - 0.07)
      mirrorGlass.rotation.y = Math.PI
      lean.add(mirrorGlass)
    }
  }

  /* ---------- engine deck ---------- */
  const deckZ0 = cRear - 0.12
  const deckZ1 = tail + 0.16
  if (spec.louvres) {
    const span = deckZ0 - deckZ1
    for (let i = 0; i < 6; i++) {
      const z = deckZ0 - span * (0.12 + (i / 6) * 0.62)
      const slat = box(hwAt(z) * 1.24, 0.02, 0.05, darkMetal, 0, topAt(z) + 0.01, z, false)
      slat.rotation.x = 0.42
      lean.add(slat)
    }
  }
  if (spec.fin) {
    const fin = box(0.045, 0.07, Math.max(0.7, (cRear - tail) * 0.62), carbon, 0, 0, 0, false)
    const fz = (cRear + tail) / 2 + 0.1
    fin.position.set(0, topAt(fz) + 0.06, fz)
    fin.rotation.x = 0.05
    lean.add(fin)
  }

  /* ---------- rear wing ---------- */
  const wing = spec.wing
  if (wing === 'gt' || wing === 'swan' || wing === 'engineCover') {
    const wz = tail + 0.3
    const wk = hwAt(wz) / 0.95
    const rise = wing === 'swan' ? 0.36 : wing === 'engineCover' ? 0.22 : 0.25
    const wy = topAt(wz) + rise
    const airfoil = new THREE.Shape()
    airfoil.moveTo(-0.2 * wk, 0.012)
    airfoil.quadraticCurveTo(0, 0.078, 0.2 * wk, 0.012)
    airfoil.lineTo(0.2 * wk, -0.012)
    airfoil.quadraticCurveTo(0, -0.042, -0.2 * wk, -0.012)
    airfoil.closePath()
    const wg = new THREE.ExtrudeGeometry(airfoil, {
      depth: 3.6 * wk,
      bevelEnabled: true,
      bevelThickness: 0.012,
      bevelSize: 0.01,
      bevelSegments: 2,
      curveSegments: 10,
    })
    wg.translate(0, 0, -1.8 * wk)
    wg.rotateY(Math.PI / 2)
    const wingMesh = mesh(wg, carbon, true)
    wingMesh.position.set(0, wy, wz)
    wingMesh.rotation.x = -0.14
    lean.add(wingMesh)
    const endX = 1.82 * wk
    for (const side of [-1, 1]) {
      const pylon = box(0.04, rise + 0.1, 0.2, carbon, side * 0.52 * wk, wy - rise / 2 - 0.02, wz + 0.06)
      pylon.rotation.x = -0.28
      lean.add(pylon)
      if (wing === 'swan') {
        const arm = box(0.036, 0.05, 0.34, carbon, side * 0.62 * wk, wy + 0.075, wz + 0.06)
        arm.rotation.x = 0.28
        lean.add(arm)
      }
      const endplate = box(0.03, 0.25, 0.48, carbon, side * endX, wy - 0.01, wz)
      endplate.rotation.x = -0.14
      lean.add(endplate)
      const endStripe = box(0.036, 0.045, 0.42, accentPaint, side * (endX + 0.002), wy + 0.095, wz - 0.005, false)
      endStripe.rotation.x = -0.14
      lean.add(endStripe)
    }
  } else if (wing === 'ducktail') {
    const dz = tail + 0.12
    const duck = box(hwAt(dz) * 1.86, 0.055, 0.26, paint, 0, topAt(dz) + 0.028, dz)
    duck.rotation.x = 0.3
    lean.add(duck)
  } else if (wing === 'lip') {
    const dz = tail + 0.1
    const lip = box(hwAt(dz) * 1.7, 0.03, 0.15, carbon, 0, topAt(dz) + 0.022, dz, false)
    lip.rotation.x = 0.16
    lean.add(lip)
  }

  /* ---------- rear fascia ---------- */
  {
    const thw = hwAt(tail)
    const [, ttop, tbot] = sampleStation(spec.body, tail)
    const midY = (ttop + tbot) / 2

    // dark rear panel
    lean.add(box(thw * 1.72, Math.max(0.26, (ttop - tbot) * 1.05), 0.045, darkMatte, 0, midY, tail + 0.03, false))

    const ty = ttop - 0.075
    if (spec.tail === 'bar') {
      lean.add(box(thw * 1.9, 0.05, 0.05, brakeMat, 0, ty, tail - 0.005, false))
      for (const side of [-1, 1]) {
        lean.add(box(0.055, 0.13, 0.05, brakeMat, side * thw * 0.76, ty - 0.02, tail - 0.005, false))
      }
    } else if (spec.tail === 'round') {
      for (const side of [-1, 1]) {
        for (const off of [0.16, 0.36]) {
          const lamp = mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.045, 18), brakeMat, false)
          lamp.rotation.x = Math.PI / 2
          lamp.position.set(side * thw * off * 1.55, ty - 0.01, tail + 0.005)
          lean.add(lamp)
          const ring = mesh(new THREE.TorusGeometry(0.08, 0.012, 8, 22), darkMatte, false)
          ring.position.set(side * thw * off * 1.55, ty - 0.01, tail + 0.01)
          lean.add(ring)
        }
      }
    } else if (spec.tail === 'quad') {
      for (const side of [-1, 1]) {
        for (let i = 0; i < 3; i++) {
          lean.add(box(0.06, 0.15, 0.05, brakeMat, side * thw * (0.5 + i * 0.16), ty - 0.01, tail - 0.005, false))
        }
      }
    } else {
      for (const side of [-1, 1]) {
        lean.add(box(thw * 0.6, 0.05, 0.05, brakeMat, side * thw * 0.5, ty - 0.02, tail - 0.005, false))
        lean.add(box(thw * 0.6, 0.05, 0.05, brakeMat, side * thw * 0.5, ty - 0.1, tail - 0.005, false))
      }
    }
    // reverse lamps
    for (const side of [-1, 1]) {
      lean.add(box(0.12, 0.035, 0.04, reverseMat, side * thw * 0.3, tbot + 0.06, tail + 0.004, false))
    }

    // diffuser
    const diff = box(thw * 2.0, 0.045, 0.44, carbon, 0, tbot + 0.02, tail + 0.16)
    diff.rotation.x = 0.18
    lean.add(diff)
    const fins = spec.id === 'hyper' || spec.id === 'prototype' ? 7 : 5
    for (let i = 0; i < fins; i++) {
      const fx = ((i / (fins - 1)) * 2 - 1) * thw * 0.8
      const fin = box(0.03, 0.2, 0.44, carbon, fx, tbot + 0.045, tail + 0.15)
      fin.rotation.x = 0.08
      lean.add(fin)
    }

    // exhausts
    const exhaustMat = spec.id === 'classic' ? chrome : darkMetal
    const exY = spec.exhaust === 'center' ? tbot + 0.1 : tbot - 0.03
    const tips: number[] = []
    if (spec.exhaust === 'dual') tips.push(-thw * 0.42, thw * 0.42)
    else if (spec.exhaust === 'quad') tips.push(-thw * 0.56, -thw * 0.36, thw * 0.36, thw * 0.56)
    else if (spec.exhaust === 'center') tips.push(-0.1, 0.1)
    for (const tx of tips) {
      const pipe = mesh(new THREE.CylinderGeometry(0.052, 0.06, 0.24, 16, 1, true), exhaustMat, false)
      pipe.rotation.x = Math.PI / 2
      pipe.position.set(tx, exY, tail - 0.02)
      lean.add(pipe)
      const inner = mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.02, 14), darkMatte, false)
      inner.rotation.x = Math.PI / 2
      inner.position.set(tx, exY, tail - 0.13)
      lean.add(inner)
    }
  }

  /* ---------- underbody + arch liners ---------- */
  {
    const under = box(hwAt(0) * 1.7, 0.07, (spec.wheel.frontZ - spec.wheel.rearZ) * 1.25, darkMatte, 0, 0.2, (spec.wheel.frontZ + spec.wheel.rearZ) / 2, false)
    lean.add(under)
    for (const side of [-1, 1]) {
      for (const [wz, wr] of [
        [spec.wheel.frontZ, spec.wheel.frontR],
        [spec.wheel.rearZ, spec.wheel.rearR],
      ] as [number, number][]) {
        const liner = box(0.34, wr * 1.6, wr * 2.8, darkMatte, side * (spec.wheel.track - 0.17), wr, wz, false)
        lean.add(liner)
      }
    }
  }

  /* ---------- number panels ---------- */
  const numberTex = makeNumberTexture(
    config.number,
    config.shortTeam,
    '#' + new THREE.Color(livery.accent === 0x15171a ? 0xf2efe8 : livery.accent).getHexString(),
    '#' + new THREE.Color(livery.secondary === 0x15171a ? 0xf2efe8 : livery.secondary).getHexString(),
  )
  numberTex.anisotropy = anisotropy
  const numberMat = new THREE.MeshStandardMaterial({
    map: numberTex,
    transparent: true,
    roughness: 0.42,
    metalness: 0.2,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
    depthWrite: false,
  })
  {
    const pz = (spec.wheel.frontZ + spec.wheel.rearZ) / 2 + 0.1
    const pw = 0.62 * bodyScale
    for (const side of [-1, 1]) {
      const panel = new THREE.Mesh(new THREE.PlaneGeometry(pw, pw * 0.75), numberMat)
      panel.position.set(side * (hwAt(pz) + 0.012), (topAt(pz) + bottomAt(pz)) / 2 + 0.06, pz)
      panel.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2
      lean.add(panel)
    }
    if (wing === 'gt' || wing === 'swan' || wing === 'engineCover') {
      const wk = hwAt(tail + 0.3) / 0.95
      const wy = topAt(tail + 0.3) + (wing === 'swan' ? 0.36 : wing === 'engineCover' ? 0.22 : 0.25)
      for (const side of [-1, 1]) {
        const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.36 * wk, 0.25 * wk), numberMat)
        plate.position.set(side * (1.84 * wk), wy, tail + 0.3)
        plate.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2
        lean.add(plate)
      }
    }
  }

  /* ---------- cabin interior ---------- */
  const eyeZ = cRear + cLen * 0.47
  const dashZ = cFront - cLen * 0.2
  const belt = Math.max(...spec.canopy.map((s) => s[3]))
  const eyeTop = sampleStation(spec.canopy, eyeZ)[1]
  const eyeY = eyeTop - 0.19
  const roofInner = eyeTop - 0.07
  const driverX = -0.34
  const dashTop = belt + 0.16
  // Tilted column: rotating the inner hub spins the wheel in its own plane.
  const steerTilt = new THREE.Group()
  const steerHub = new THREE.Group()
  {
    const cabin = new THREE.Group()
    lean.add(cabin)
    const cabinHalf = sampleStation(spec.canopy, eyeZ)[0] * 0.92
    const dashWidth = Math.min(1.3, cabinHalf * 2)

    // dashboard + padded brow
    const dash = box(dashWidth, 0.15, 0.34, alcantara, 0, dashTop - 0.075, dashZ, false)
    cabin.add(dash)
    cabin.add(box(dashWidth * 0.96, 0.05, 0.4, leather, 0, dashTop + 0.012, dashZ - 0.02, false))
    // ambient light strip under the dash edge
    cabin.add(box(dashWidth * 0.9, 0.012, 0.012, ambientMat, 0, dashTop - 0.16, dashZ - 0.17, false))

    // instrument binnacle + live cluster
    const binn = box(0.44, 0.09, 0.2, leather, driverX, dashTop + 0.05, dashZ - 0.04, false)
    binn.rotation.x = -0.18
    cabin.add(binn)
    const display = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.17), screenMat)
    display.position.set(driverX, dashTop + 0.005, dashZ - 0.175)
    display.rotation.set(-0.22, Math.PI, 0)
    display.renderOrder = 1
    cabin.add(display)

    // centre touchscreen
    const centre = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.19), new THREE.MeshBasicMaterial({ color: 0x0a121a, toneMapped: false }))
    centre.position.set(0.06, dashTop + 0.012, dashZ - 0.2)
    centre.rotation.set(-0.3, Math.PI, 0)
    cabin.add(centre)
    cabin.add(box(0.32, 0.21, 0.012, darkMetal, 0.06, dashTop + 0.012, dashZ - 0.187, false))

    // steering wheel (tilted column, rotates with steering input)
    steerTilt.position.set(driverX, dashTop - 0.02, dashZ - 0.3)
    steerTilt.rotation.x = -0.34
    cabin.add(steerTilt)
    const rim = mesh(new THREE.TorusGeometry(0.165, 0.019, 10, 28), leather, false)
    steerHub.add(rim)
    const hubCap = mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.04, 18), darkMetal, false)
    hubCap.rotation.x = Math.PI / 2
    steerHub.add(hubCap)
    for (const a of [0, (Math.PI * 2) / 3, (Math.PI * 4) / 3]) {
      const sp = box(0.026, 0.12, 0.02, darkMetal, 0, 0, 0, false)
      sp.position.set(-Math.sin(a) * 0.075, Math.cos(a) * 0.075, 0)
      sp.rotation.z = -a
      steerHub.add(sp)
    }
    steerHub.add(box(0.03, 0.022, 0.024, accentPaint, 0, 0.165, 0, false))
    // steering animation rotates this child in the tilted wheel plane
    steerTilt.add(steerHub)

    // centre console
    const consoleZ = (eyeZ + dashZ) / 2 - 0.1
    const consoleLen = Math.max(0.5, dashZ - eyeZ)
    cabin.add(box(0.2, 0.2, consoleLen, alcantara, 0, belt - 0.11, consoleZ, false))
    cabin.add(box(0.06, 0.02, consoleLen * 0.9, carbon, 0, belt - 0.005, consoleZ, false))
    const shifter = mesh(new THREE.CylinderGeometry(0.022, 0.028, 0.1, 12), darkMetal, false)
    shifter.position.set(0, belt + 0.04, eyeZ + 0.12)
    cabin.add(shifter)

    // seats — sized to the cabin so tall-sill coupes and low supercars both fit
    const seatZ = eyeZ - 0.18
    const floor = belt - 0.22
    const backH = Math.min(0.52, Math.max(0.3, eyeTop - 0.3 - floor))
    const backY = floor + 0.12 + backH / 2
    const headY = floor + 0.12 + backH + 0.01
    for (const sx of [-0.34, 0.34]) {
      cabin.add(box(0.44, 0.11, 0.5, leather, sx, floor + 0.06, seatZ - 0.02, false))
      const back = box(0.44, backH, 0.09, leather, sx, backY, seatZ - 0.26, false)
      back.rotation.x = 0.2
      cabin.add(back)
      cabin.add(box(0.24, 0.12, 0.09, leather, sx, headY, seatZ - 0.31, false))
      if (detail === 'full') {
        for (const bs of [-1, 1]) {
          cabin.add(box(0.07, 0.18, 0.44, leather, sx + bs * 0.2, floor + 0.14, seatZ - 0.02, false))
          const bolster = box(0.07, backH * 0.68, 0.16, leather, sx + bs * 0.2, backY - 0.02, seatZ - 0.24, false)
          bolster.rotation.x = 0.2
          cabin.add(bolster)
        }
        // harness stripe
        cabin.add(box(0.06, backH * 0.8, 0.012, accentPaint, sx, backY, seatZ - 0.205, false))
      }
    }

    if (detail === 'full') {
      // door cards
      for (const side of [-1, 1]) {
        const card = box(0.04, 0.42, Math.max(0.8, cLen * 0.52), alcantara, side * (cabinHalf - 0.01), belt - 0.12, eyeZ + 0.12, false)
        cabin.add(card)
        cabin.add(box(0.05, 0.025, 0.26, carbon, side * (cabinHalf - 0.03), belt + 0.04, eyeZ + 0.1, false))
        cabin.add(box(0.045, 0.02, 0.02, ambientMat, side * (cabinHalf - 0.035), belt - 0.06, eyeZ + 0.12, false))
      }
      // pedals
      cabin.add(box(0.07, 0.11, 0.02, darkMetal, driverX - 0.08, floor + 0.14, dashZ - 0.3, false))
      cabin.add(box(0.07, 0.11, 0.02, darkMetal, driverX + 0.06, floor + 0.14, dashZ - 0.3, false))
      // rear-view mirror
      const mirrorZ = cFront - cLen * 0.16
      const mirror = box(0.24, 0.06, 0.03, darkMatte, 0, roofInner - 0.05, mirrorZ, false)
      cabin.add(mirror)
      cabin.add(box(0.21, 0.045, 0.008, darkMetal, 0, roofInner - 0.05, mirrorZ - 0.018, false))
      cabin.add(box(0.016, 0.07, 0.016, darkMatte, 0, roofInner, mirrorZ, false))
    }
  }

  /* ---------- wheels ---------- */
  const wheels: WheelVisual[] = []
  const wheelStyle = livery.wheel ?? 'twin5'
  for (const front of [true, false]) {
    for (const side of [-1, 1]) {
      const radius = front ? spec.wheel.frontR : spec.wheel.rearR
      const width = front ? spec.wheel.frontW : spec.wheel.rearW
      const zPos = front ? spec.wheel.frontZ : spec.wheel.rearZ
      const xPos = side * spec.wheel.track
      const parts = getWheelParts(wheelStyle, radius, width)
      const wRoot = new THREE.Group()
      wRoot.position.set(xPos, radius, zPos)
      const spin = new THREE.Group()
      wRoot.add(spin)

      spin.add(mesh(parts.tire, tireMat, true))
      spin.add(mesh(parts.rim, rimMat, true))
      spin.add(mesh(parts.disc, discMat, true))

      // dark inner shield so you never see straight through the wheel
      const shield = mesh(new THREE.CircleGeometry(radius * 0.64, 24), darkMatte, false)
      shield.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2
      shield.position.x = -side * width * 0.72
      spin.add(shield)

      // brake caliper stays fixed while the disc spins
      const k = radius / 0.36
      const caliper = mesh(new THREE.BoxGeometry(0.06 * k, 0.145 * k, 0.095 * k), caliperMat, true)
      caliper.position.set(side * width * 0.76, 0.03 * k, -radius * 0.26)
      caliper.rotation.x = 0.35
      wRoot.add(caliper)

      root.add(wRoot)
      wheels.push({ root: wRoot, spin, radius, front, side, localX: xPos, localZ: zPos })
    }
  }

  /* ---------- contact shadow ---------- */
  const blob = new THREE.Mesh(
    new THREE.PlaneGeometry(spec.wheel.track * 3.1, (nose - tail) * 1.24),
    new THREE.MeshBasicMaterial({
      map: sharedTex.blob,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
      color: 0x000000,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    }),
  )
  blob.rotation.x = -Math.PI / 2
  blob.position.y = 0.075
  blob.renderOrder = 2
  root.add(blob)

  const reflective: THREE.MeshStandardMaterial[] = [
    paint,
    stripePaint,
    accentPaint,
    carbon,
    carbonMatte,
    glass,
    darkMetal,
    rimMat,
    discMat,
    caliperMat,
  ]
  if (spec.chrome) reflective.push(chrome)

  const api: CarVisual = {
    root,
    lean,
    wheels,
    reflective,
    brakeMat,
    numberMat,
    cockpitEye: new THREE.Vector3(driverX, eyeY, eyeZ),
    hoodEye: new THREE.Vector3(0, topAt(cFront + (nose - cFront) * 0.2) + 0.05, cFront + (nose - cFront) * 0.22),
    bumperEye: new THREE.Vector3(0, bottomAt(nose) + 0.13, nose + 0.02),
    setSteer(steerRad: number) {
      for (const w of wheels) {
        if (w.front) w.root.rotation.y = steerRad
      }
      steerHub.rotation.z = -steerRad * 2.6
    },
    setBrake(amount: number) {
      brakeMat.emissiveIntensity = 0.95 + amount * 3.6
    },
    setHeadlights(intensity: number) {
      headMat.emissiveIntensity = intensity
    },
    spinWheels(deltaDistance: number, lock: number) {
      for (const w of wheels) {
        const d = (deltaDistance / w.radius) * (1 - lock * 0.92)
        w.spin.rotation.x = (w.spin.rotation.x + d) % (Math.PI * 2)
      }
    },
    updateCluster(kmh: number, rpm: number, gear: number) {
      cluster.update(kmh, rpm, gear)
    },
  }
  return api
}
