import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { DriverConfig } from './config'
import type { CarDamageVisual } from './Damage'
import { makeCarbonTexture, makeNumberTexture } from './textures'

const clamp01 = (v: number) => Math.min(1, Math.max(0, v))

/* ------------------------------------------------------------------ */
/* Shared geometry                                                     */
/* ------------------------------------------------------------------ */

type Station = [z: number, halfWidth: number, top: number, bottom: number]

const BODY_STATIONS: Station[] = [
  [-2.38, 0.70, 0.76, 0.43],
  [-2.27, 0.9, 0.825, 0.28],
  [-1.95, 0.995, 0.86, 0.205],
  [-1.55, 1.01, 0.868, 0.19],
  [-1.15, 0.95, 0.835, 0.18],
  [-0.7, 0.89, 0.785, 0.165],
  [-0.1, 0.868, 0.755, 0.16],
  [0.5, 0.885, 0.75, 0.16],
  [1.0, 0.97, 0.782, 0.17],
  [1.4, 1.0, 0.805, 0.185],
  [1.8, 0.95, 0.755, 0.2],
  [2.1, 0.86, 0.645, 0.24],
  [2.3, 0.72, 0.525, 0.29],
  [2.41, 0.47, 0.405, 0.325],
]

const CANOPY_STATIONS: Station[] = [
  [-1.62, 0.64, 0.795, 0.62],
  [-1.42, 0.69, 0.885, 0.62],
  [-1.1, 0.735, 1.05, 0.62],
  [-0.72, 0.75, 1.145, 0.62],
  [-0.32, 0.75, 1.185, 0.62],
  [0.08, 0.74, 1.18, 0.62],
  [0.42, 0.70, 1.105, 0.62],
  [0.72, 0.66, 0.955, 0.62],
  [0.98, 0.6, 0.805, 0.62],
  [1.12, 0.54, 0.735, 0.62],
]

function sampleStation(stations: Station[], z: number): [number, number, number] {
  const n = stations.length
  if (z <= stations[0][0]) return [stations[0][1], stations[0][2], stations[0][3]]
  if (z >= stations[n - 1][0]) return [stations[n - 1][1], stations[n - 1][2], stations[n - 1][3]]
  let i = 0
  while (i < n - 2 && z > stations[i + 1][0]) i++
  const a = stations[i]
  const b = stations[i + 1]
  let t = (z - a[0]) / (b[0] - a[0])
  t = t * t * (3 - 2 * t)
  return [a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, a[3] + (b[3] - a[3]) * t]
}

function arch(z: number) {
  const rear = 0.56 * Math.exp(-(((z + 1.38) / 0.37) ** 2))
  const front = 0.535 * Math.exp(-(((z - 1.38) / 0.36) ** 2))
  return rear + front
}

function superPoint(hw: number, top: number, bottom: number, theta: number, n = 3.6): [number, number] {
  const cy = (top + bottom) / 2
  const ry = (top - bottom) / 2
  const c = Math.cos(theta)
  const s = Math.sin(theta)
  const x = hw * Math.sign(c) * Math.abs(c) ** (2 / n)
  const y = cy + ry * Math.sign(s) * Math.abs(s) ** (2 / n)
  return [x, y]
}

function buildBodyGeometry() {
  const Z_STEPS = 92
  const RAD = 30
  const pos: number[] = []
  const uv: number[] = []
  const idx: number[] = []
  const zMin = -2.38
  const zMax = 2.41
  for (let k = 0; k <= Z_STEPS; k++) {
    const z = zMin + ((zMax - zMin) * k) / Z_STEPS
    const [hw, top, baseBottom] = sampleStation(BODY_STATIONS, z)
    const bottom = baseBottom + arch(z)
    for (let r = 0; r < RAD; r++) {
      const theta = (r / RAD) * Math.PI * 2
      const [x, y] = superPoint(hw, top, bottom, theta)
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

function buildCanopyGeometry() {
  const Z_STEPS = 44
  const RAD = 26
  const zMin = -1.62
  const zMax = 1.12
  const pos: number[] = []
  const uv: number[] = []
  const idx: number[] = []
  for (let k = 0; k <= Z_STEPS; k++) {
    const z = zMin + ((zMax - zMin) * k) / Z_STEPS
    const [hw, top, bottom] = sampleStation(CANOPY_STATIONS, z)
    for (let r = 0; r < RAD; r++) {
      const theta = (r / RAD) * Math.PI * 2
      const [x, y] = superPoint(hw, top, bottom, theta, 2.9)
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

/** Painted arc over the canopy (roof panel or stripe) */
function buildCanopyArc(z0: number, z1: number, thetaFn: (z: number) => [number, number], offset: number, cols = 10) {
  const steps = Math.max(8, Math.round((z1 - z0) / 0.055))
  const pos: number[] = []
  const idx: number[] = []
  for (let k = 0; k <= steps; k++) {
    const z = z0 + ((z1 - z0) * k) / steps
    const [hw, top, bottom] = sampleStation(CANOPY_STATIONS, z)
    const cy = (top + bottom) / 2
    const ry = (top - bottom) / 2
    const [th0, th1] = thetaFn(z)
    for (let c = 0; c <= cols; c++) {
      const theta = th0 + ((th1 - th0) * c) / cols
      const co = Math.cos(theta)
      const si = Math.sin(theta)
      const x = (hw + offset) * Math.sign(co) * Math.abs(co) ** (2 / 2.9)
      const y = cy + (ry + offset) * Math.sign(si) * Math.abs(si) ** (2 / 2.9)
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

function buildBodyStripe(xCenters: number[], width: number) {
  // front hood + rear deck stripes following the body top line
  const pos: number[] = []
  const idx: number[] = []
  const ranges: [number, number][] = [
    [0.96, 2.33],
    [-2.33, -1.5],
  ]
  const addStrip = (x0: number, x1: number, zA: number, zB: number) => {
    const steps = Math.ceil(Math.abs(zB - zA) / 0.07)
    const base = pos.length / 3
    for (let k = 0; k <= steps; k++) {
      const z = zA + ((zB - zA) * k) / steps
      const [, top] = sampleStation(BODY_STATIONS, z)
      const zc = Math.min(2.3, z)
      const topY = sampleStation(BODY_STATIONS, zc)[1] + 0.012
      // slight curvature drop at the edges
      const drop = (v: number) => 0.018 * (v * v) / 0.08
      pos.push(x0, topY - drop(x0), z)
      pos.push(x1, topY - drop(x1), z)
      if (k === 0 && top === undefined) continue
    }
    for (let k = 0; k < steps; k++) {
      const a = base + k * 2
      const b = a + 1
      const c = a + 2
      const d = a + 3
      idx.push(a, b, c, b, d, c)
    }
  }
  for (const [zA, zB] of ranges) {
    for (const xc of xCenters) {
      addStrip(xc - width / 2, xc + width / 2, zA, zB)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}

let cache: {
  body: THREE.BufferGeometry
  canopy: THREE.BufferGeometry
  roof: THREE.BufferGeometry
  tire: THREE.BufferGeometry
  rim: THREE.BufferGeometry
  disc: THREE.BufferGeometry
  carbon: THREE.Texture
  blob: THREE.Texture
} | null = null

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

function getCache() {
  if (cache) return cache
  // tyres: lathed profile revolved into a rounded slick
  const profile = [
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
  ].map(([r, a]) => new THREE.Vector2(r, a))
  const tire = new THREE.LatheGeometry(profile, 40)
  tire.rotateZ(-Math.PI / 2)

  // rim: barrel + face rings + split spokes + hub
  const parts: THREE.BufferGeometry[] = []
  for (const sx of [-1, 1]) {
    const ring = new THREE.TorusGeometry(0.232, 0.014, 6, 32)
    ring.rotateY(Math.PI / 2)
    ring.translate(sx * 0.132, 0, 0)
    parts.push(ring)
    // five twin spokes
    for (let k = 0; k < 5; k++) {
      for (const off of [-0.105, 0.105]) {
        const angle = (k / 5) * Math.PI * 2 + off
        const spoke = new THREE.BoxGeometry(0.016, 0.178, 0.03)
        spoke.translate(sx * 0.13, 0.126, 0)
        spoke.rotateX(angle)
        parts.push(spoke)
      }
    }
  }
  const hub = new THREE.CylinderGeometry(0.058, 0.058, 0.288, 18)
  hub.rotateZ(Math.PI / 2)
  parts.push(hub)
  const lug = new THREE.CylinderGeometry(0.076, 0.076, 0.02, 18)
  lug.rotateZ(Math.PI / 2)
  lug.translate(0.146, 0, 0)
  parts.push(lug)
  const rim = mergeGeometries(parts, false)!

  const disc = new THREE.CylinderGeometry(0.186, 0.186, 0.03, 28)
  disc.rotateZ(Math.PI / 2)

  cache = {
    body: buildBodyGeometry(),
    canopy: buildCanopyGeometry(),
    roof: buildCanopyArc(-1.24, 0.52, () => [Math.PI * 0.28, Math.PI * 0.72], 0.011, 14),
    tire,
    rim,
    disc,
    carbon: makeCarbonTexture(),
    blob: makeBlobTexture(),
  }
  return cache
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
  brakeMat: THREE.MeshStandardMaterial
  numberMat: THREE.MeshStandardMaterial
  setSteer: (steerRad: number) => void
  setBrake: (amount: number) => void
  spinWheels: (deltaDistance: number, lock: number) => void
  setDamage: (damage: CarDamageVisual) => void
}

function mesh(geo: THREE.BufferGeometry, mat: THREE.Material, cast = true, receive = false) {
  const m = new THREE.Mesh(geo, mat)
  m.castShadow = cast
  m.receiveShadow = receive
  return m
}

function box(w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number, cast = false) {
  const m = mesh(new THREE.BoxGeometry(w, h, d), mat, cast)
  m.position.set(x, y, z)
  return m
}

function tubeFromPoints(points: THREE.Vector3[], radius: number, mat: THREE.Material, seg = 16) {
  const curve = new THREE.CatmullRomCurve3(points)
  const geo = new THREE.TubeGeometry(curve, seg, radius, 7, false)
  return mesh(geo, mat, false)
}

export function createCarVisual(config: DriverConfig, anisotropy = 4): CarVisual {
  const c = getCache()
  const livery = config.livery
  const root = new THREE.Group()
  root.name = `car-${config.id}`
  const lean = new THREE.Group()
  root.add(lean)

  const paint = new THREE.MeshPhysicalMaterial({
    color: livery.primary,
    metalness: livery.metallic,
    roughness: livery.roughness,
    clearcoat: 1,
    clearcoatRoughness: 0.035,
    envMapIntensity: 1.35,
  })
  const stripePaint = new THREE.MeshPhysicalMaterial({
    color: livery.stripeColor,
    metalness: 0.4,
    roughness: 0.24,
    clearcoat: 1,
    clearcoatRoughness: 0.04,
    envMapIntensity: 1.25,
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
    clearcoatRoughness: 0.04,
    envMapIntensity: 1.2,
  })
  const carbon = new THREE.MeshStandardMaterial({
    map: c.carbon,
    color: 0xdfe2e6,
    metalness: 0.38,
    roughness: 0.36,
    envMapIntensity: 1.0,
  })
  const carbonMatte = new THREE.MeshStandardMaterial({
    map: c.carbon,
    color: 0x8a8f96,
    metalness: 0.22,
    roughness: 0.55,
    envMapIntensity: 0.7,
  })
  const glass = new THREE.MeshPhysicalMaterial({
    color: 0x070d14,
    metalness: 0.86,
    roughness: 0.055,
    clearcoat: 1,
    clearcoatRoughness: 0.03,
    envMapIntensity: 2.1,
    transparent: true,
    opacity: 0.94,
  })
  const darkMatte = new THREE.MeshStandardMaterial({ color: 0x0a0b0d, roughness: 0.82, metalness: 0.15 })
  const darkMetal = new THREE.MeshStandardMaterial({ color: 0x2d3034, roughness: 0.28, metalness: 0.9, envMapIntensity: 1.2 })
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x0b0b0c, roughness: 0.9, metalness: 0.0 })
  const rimMat = new THREE.MeshStandardMaterial({
    color: livery.alloy,
    metalness: 0.96,
    roughness: 0.21,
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
    emissiveIntensity: 2.4,
    roughness: 0.22,
    metalness: 0.1,
  })
  const brakeMat = new THREE.MeshStandardMaterial({
    color: 0x3a0404,
    emissive: 0xff150c,
    emissiveIntensity: 1.35,
    roughness: 0.28,
    metalness: 0.15,
  })

  /* ---------- crash damage references ---------- */
  const paintBase = new THREE.Color(livery.primary)
  const stripeBase = new THREE.Color(livery.stripeColor)
  const accentBase = new THREE.Color(livery.accent)
  const glassBase = new THREE.Color(0x070d14)
  const headBase = new THREE.Color(0xfff6e6)
  const scuffColor = new THREE.Color(0x26221f)
  const scrubbedColor = new THREE.Color(0x8a9096)

  const crackMat = new THREE.MeshBasicMaterial({
    color: 0xd6e8ff,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  })
  const crackGroup = new THREE.Group()
  crackGroup.visible = false
  const windY = (x: number, z: number) => {
    const [hw, top, bottom] = sampleStation(CANOPY_STATIONS, z)
    const cy = (top + bottom) / 2
    const ry = (top - bottom) / 2
    const u = Math.min(1, Math.abs(x) / hw)
    return cy + ry * Math.pow(Math.max(0, 1 - Math.pow(u, 2.9)), 1 / 2.9) + 0.014
  }
  const addCrack = (path: [number, number][]) => {
    const curve = new THREE.CatmullRomCurve3(path.map(([x, z]) => new THREE.Vector3(x, windY(x, z), z)))
    const crack = mesh(new THREE.TubeGeometry(curve, 12, 0.0055, 3, false), crackMat, false)
    crack.renderOrder = 5
    crackGroup.add(crack)
  }
  addCrack([
    [0.06, 0.74],
    [0.16, 0.65],
    [0.29, 0.59],
    [0.35, 0.51],
  ])
  addCrack([
    [0.06, 0.74],
    [-0.03, 0.83],
    [-0.19, 0.9],
    [-0.28, 0.98],
  ])
  addCrack([
    [0.06, 0.74],
    [0.18, 0.83],
    [0.32, 0.94],
  ])
  addCrack([
    [0.06, 0.74],
    [-0.02, 0.66],
    [-0.15, 0.59],
  ])
  addCrack([
    [0.06, 0.74],
    [-0.12, 0.77],
    [-0.22, 0.72],
  ])
  addCrack([
    [-0.19, 0.9],
    [-0.08, 0.86],
    [0.01, 0.9],
  ])
  addCrack([
    [0.16, 0.65],
    [0.08, 0.6],
    [0.02, 0.55],
  ])
  lean.add(crackGroup)

  /* ---------- main body shell ---------- */
  const body = mesh(c.body, paint)
  lean.add(body)

  /* ---------- greenhouse ---------- */
  const canopy = mesh(c.canopy, glass, true, false)
  canopy.renderOrder = 3
  lean.add(canopy)
  const roof = mesh(c.roof, paint)
  lean.add(roof)

  // pillars
  for (const side of [-1, 1]) {
    const A: THREE.Vector3[] = []
    for (const z of [0.5, 0.68, 0.86, 1.0]) {
      const [hw, top, bottom] = sampleStation(CANOPY_STATIONS, z)
      const theta = side > 0 ? Math.PI * 0.265 : Math.PI * 0.735
      const cy = (top + bottom) / 2
      const ry = (top - bottom) / 2
      const co = Math.cos(theta)
      const si = Math.sin(theta)
      A.push(new THREE.Vector3((hw + 0.014) * Math.sign(co) * Math.abs(co) ** (2 / 2.9), cy + (ry + 0.014) * Math.sign(si) * Math.abs(si) ** (2 / 2.9), z))
    }
    lean.add(tubeFromPoints(A, 0.027, paint, 12))

    const C: THREE.Vector3[] = [
      new THREE.Vector3(side * 0.51, 1.095, -1.22),
      new THREE.Vector3(side * 0.58, 1.0, -1.38),
      new THREE.Vector3(side * 0.65, 0.905, -1.52),
      new THREE.Vector3(side * 0.68, 0.855, -1.66),
    ]
    lean.add(tubeFromPoints(C, 0.032, paint, 14))

    // roof rail
    const R: THREE.Vector3[] = []
    for (const z of [-1.22, -0.9, -0.5, -0.1, 0.25, 0.5]) {
      const [hw, top, bottom] = sampleStation(CANOPY_STATIONS, z)
      const theta = side > 0 ? Math.PI * 0.288 : Math.PI * 0.712
      const cy = (top + bottom) / 2
      const ry = (top - bottom) / 2
      const co = Math.cos(theta)
      const si = Math.sin(theta)
      R.push(new THREE.Vector3((hw + 0.016) * Math.sign(co) * Math.abs(co) ** (2 / 2.9), cy + (ry + 0.016) * Math.sign(si) * Math.abs(si) ** (2 / 2.9), z))
    }
    lean.add(tubeFromPoints(R, 0.022, paint, 16))
  }

  /* ---------- livery stripes ---------- */
  if (livery.stripes !== 'none') {
    const centers = livery.stripes === 'twin' ? [-0.17, 0.17] : [0]
    const width = livery.stripes === 'twin' ? 0.125 : 0.3
    lean.add(mesh(buildBodyStripe(centers, width), stripePaint, false))
    // roof stripes
    if (livery.stripes === 'twin') {
      for (const s of [-1, 1]) {
        const g = buildCanopyArc(
          -1.2,
          0.46,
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
      const g = buildCanopyArc(-1.2, 0.46, () => [Math.PI / 2 - 0.235, Math.PI / 2 + 0.235], 0.024, 6)
      lean.add(mesh(g, stripePaint, false))
    }
  }

  /* ---------- aero & body details ---------- */
  // front splitter (extruded plan shape)
  {
    const shape = new THREE.Shape()
    shape.moveTo(-0.84, -0.35)
    shape.lineTo(-0.95, 0.16)
    shape.quadraticCurveTo(-0.97, 0.46, -0.78, 0.56)
    shape.lineTo(-0.5, 0.62)
    shape.lineTo(0.5, 0.62)
    shape.lineTo(0.78, 0.56)
    shape.quadraticCurveTo(0.97, 0.46, 0.95, 0.16)
    shape.lineTo(0.84, -0.35)
    shape.closePath()
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.032,
      bevelEnabled: true,
      bevelThickness: 0.012,
      bevelSize: 0.012,
      bevelSegments: 2,
      curveSegments: 10,
    })
    geo.rotateX(Math.PI / 2)
    const splitter = mesh(geo, carbon, true)
    splitter.position.set(0, 0.128, 1.93)
    lean.add(splitter)
    // accent lip
    const lip = box(1.35, 0.016, 0.035, accentPaint, 0, 0.125, 2.49, false)
    lean.add(lip)
  }

  // side canards
  for (const side of [-1, 1]) {
    const canard = box(0.28, 0.018, 0.16, carbon, side * 0.9, 0.35, 2.08)
    canard.rotation.set(0.1, side * -0.52, side * 0.3)
    lean.add(canard)
    const canard2 = box(0.22, 0.016, 0.14, carbon, side * 0.92, 0.255, 2.2)
    canard2.rotation.set(0.1, side * -0.52, side * 0.32)
    lean.add(canard2)
  }

  // side skirts + end fins
  for (const side of [-1, 1]) {
    const skirt = box(0.075, 0.065, 1.78, carbon, side * 0.9, 0.135, 0.02)
    lean.add(skirt)
    const finF = box(0.085, 0.15, 0.26, carbon, side * 0.9, 0.17, 0.93)
    finF.rotation.x = 0.18
    lean.add(finF)
    const finR = box(0.085, 0.16, 0.3, carbon, side * 0.92, 0.18, -0.92)
    finR.rotation.x = -0.2
    lean.add(finR)
  }

  // front intakes and grille
  {
    const grille = box(1.02, 0.17, 0.07, darkMatte, 0, 0.33, 2.385, false)
    grille.rotation.x = -0.2
    lean.add(grille)
    for (const side of [-1, 1]) {
      const intake = box(0.36, 0.2, 0.08, darkMatte, side * 0.64, 0.34, 2.285, false)
      intake.rotation.set(-0.12, side * 0.42, side * 0.1)
      lean.add(intake)
      const strake = box(0.3, 0.018, 0.035, accentPaint, side * 0.62, 0.405, 2.31, false)
      strake.rotation.set(-0.12, side * 0.42, 0)
      lean.add(strake)
    }
    // central hood crease / vent
    const ventL = box(0.24, 0.012, 0.34, darkMatte, -0.34, 0.765, 1.72, false)
    ventL.rotation.x = -0.115
    lean.add(ventL)
    const ventR = box(0.24, 0.012, 0.34, darkMatte, 0.34, 0.765, 1.72, false)
    ventR.rotation.x = -0.115
    lean.add(ventR)
    // nose badge
    const badge = box(0.07, 0.014, 0.22, accentPaint, 0, 0.505, 2.3, false)
    badge.rotation.x = -0.26
    lean.add(badge)
  }

  // headlights
  for (const side of [-1, 1]) {
    const housing = box(0.37, 0.105, 0.13, darkMatte, side * 0.58, 0.565, 2.175, false)
    housing.rotation.set(-0.16, side * 0.42, side * -0.1)
    lean.add(housing)
    const led = box(0.31, 0.038, 0.045, headMat, side * 0.6, 0.586, 2.225, false)
    led.rotation.set(-0.16, side * 0.42, side * -0.1)
    lean.add(led)
    const drl = box(0.035, 0.1, 0.055, headMat, side * 0.735, 0.535, 2.13, false)
    drl.rotation.set(-0.16, side * 0.42, side * -0.1)
    lean.add(drl)
  }

  // side intakes
  for (const side of [-1, 1]) {
    const intake = box(0.035, 0.21, 0.46, darkMatte, side * 0.925, 0.57, -0.66, false)
    intake.rotation.y = side * -0.08
    lean.add(intake)
    const scoop = box(0.07, 0.035, 0.52, paint, side * 0.94, 0.69, -0.66, false)
    scoop.rotation.z = side * -0.25
    lean.add(scoop)
    const vane = box(0.03, 0.15, 0.03, accentPaint, side * 0.95, 0.58, -0.44, false)
    lean.add(vane)
  }

  // mirrors
  for (const side of [-1, 1]) {
    const stalk = box(0.18, 0.026, 0.04, carbonMatte, side * 0.9, 0.9, 0.56, false)
    stalk.rotation.z = side * 0.25
    lean.add(stalk)
    const housing = mesh(new THREE.SphereGeometry(0.085, 16, 12), paint, true)
    housing.scale.set(1.35, 0.62, 0.9)
    housing.position.set(side * 1.015, 0.935, 0.55)
    lean.add(housing)
    const glassM = mesh(new THREE.CircleGeometry(0.06, 14), darkMetal, false)
    glassM.scale.set(0.7, 0.95, 1)
    glassM.position.set(side * 1.005, 0.935, 0.485)
    glassM.rotation.y = Math.PI
    lean.add(glassM)
  }

  // engine cover louvres
  for (let i = 0; i < 6; i++) {
    const z = -1.62 - i * 0.095
    const [, top] = sampleStation(BODY_STATIONS, z)
    const slat = box(0.62, 0.022, 0.05, darkMetal, 0, top + 0.008, z, false)
    slat.rotation.x = 0.42
    lean.add(slat)
  }
  // central spine fin
  {
    const spine = box(0.05, 0.06, 1.0, carbon, 0, 0.865, -1.82, false)
    spine.rotation.x = 0.06
    lean.add(spine)
  }

  // rear wing
  {
    const airfoil = new THREE.Shape()
    airfoil.moveTo(-0.2, 0.012)
    airfoil.quadraticCurveTo(0.0, 0.078, 0.2, 0.012)
    airfoil.lineTo(0.2, -0.012)
    airfoil.quadraticCurveTo(0.0, -0.042, -0.2, -0.012)
    airfoil.closePath()
    const wg = new THREE.ExtrudeGeometry(airfoil, {
      depth: 1.84,
      bevelEnabled: true,
      bevelThickness: 0.012,
      bevelSize: 0.01,
      bevelSegments: 2,
      curveSegments: 10,
    })
    wg.translate(0, 0, -0.92)
    wg.rotateY(Math.PI / 2)
    const wing = mesh(wg, carbon, true)
    wing.position.set(0, 1.095, -2.09)
    wing.rotation.x = -0.14
    lean.add(wing)
    // pylons
    for (const side of [-1, 1]) {
      const pylon = box(0.04, 0.36, 0.2, carbon, side * 0.52, 0.98, -2.02)
      pylon.rotation.x = -0.28
      lean.add(pylon)
      const endplate = box(0.03, 0.25, 0.48, carbon, side * 0.93, 1.085, -2.09)
      endplate.rotation.x = -0.14
      lean.add(endplate)
      const endStripe = box(0.036, 0.045, 0.42, accentPaint, side * 0.932, 1.18, -2.095, false)
      endStripe.rotation.x = -0.14
      lean.add(endStripe)
    }
  }

  // rear fascia, tail light, diffuser, exhausts
  {
    const rearPanel = box(1.32, 0.345, 0.045, darkMatte, 0, 0.585, -2.365, false)
    lean.add(rearPanel)
    const bar = box(1.38, 0.052, 0.05, brakeMat, 0, 0.655, -2.385, false)
    lean.add(bar)
    for (const side of [-1, 1]) {
      const tailV = box(0.055, 0.15, 0.05, brakeMat, side * 0.63, 0.6, -2.382, false)
      lean.add(tailV)
      const exhaust = mesh(new THREE.CylinderGeometry(0.062, 0.072, 0.24, 16, 1, true), darkMetal, false)
      exhaust.rotation.x = Math.PI / 2
      exhaust.position.set(side * 0.22, 0.385, -2.34)
      lean.add(exhaust)
      const exhaustInner = box(0.095, 0.095, 0.03, darkMatte, side * 0.22, 0.385, -2.435, false)
      lean.add(exhaustInner)
    }
    const diffuser = box(1.5, 0.045, 0.46, carbon, 0, 0.29, -2.22)
    diffuser.rotation.x = 0.18
    lean.add(diffuser)
    for (const x of [-0.62, -0.31, 0, 0.31, 0.62]) {
      const fin = box(0.032, 0.22, 0.46, carbon, x, 0.31, -2.23)
      fin.rotation.x = 0.08
      lean.add(fin)
    }
    // rear number panel on the wing endplates (both sides)
  }

  // underbody + arch liners
  lean.add(box(1.52, 0.07, 3.25, darkMatte, 0, 0.2, 0.02, false))
  for (const side of [-1, 1]) {
    for (const z of [-1.38, 1.38]) {
      lean.add(box(0.4, 0.62, 1.04, darkMatte, side * 0.69, 0.52, z, false))
    }
  }

  // door number panels + rear number plates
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
  for (const side of [-1, 1]) {
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.465), numberMat)
    panel.position.set(side * 0.876, 0.525, -0.02)
    panel.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2
    lean.add(panel)
  }
  for (const side of [-1, 1]) {
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.27), numberMat)
    plate.position.set(side * 0.952, 1.085, -2.09)
    plate.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2
    plate.scale.set(1, 0.95, 1)
    lean.add(plate)
  }

  /* ---------- wheels ---------- */
  const wheels: WheelVisual[] = []
  for (const front of [true, false]) {
    for (const side of [-1, 1]) {
      const isRear = !front
      const radius = isRear ? 0.375 : 0.356
      const zPos = front ? 1.38 : -1.38
      const xPos = side * 0.862
      const wRoot = new THREE.Group()
      wRoot.position.set(xPos, radius, zPos)
      const spin = new THREE.Group()
      const scale = isRear ? 1.045 : 1.0
      spin.scale.set(scale, isRear ? 1.04 : 1.0, scale)
      wRoot.add(spin)

      const tire = mesh(c.tire, tireMat, true)
      spin.add(tire)
      const rim = mesh(c.rim, rimMat, false)
      spin.add(rim)
      const disc = mesh(c.disc, discMat, false)
      spin.add(disc)
      // dark inner shield so you never see straight through the wheel
      const shield = mesh(new THREE.CircleGeometry(0.232, 24), darkMatte, false)
      shield.rotation.y = Math.PI / 2
      shield.position.x = side > 0 ? -0.128 : 0.128
      if (side < 0) shield.rotation.y = -Math.PI / 2
      spin.add(shield)

      // brake caliper stays fixed while the disc spins
      const caliper = mesh(new THREE.BoxGeometry(0.062, 0.145, 0.095), caliperMat, false)
      caliper.position.set(side * 0.138, 0.02, -0.095)
      caliper.rotation.x = 0.35
      wRoot.add(caliper)

      root.add(wRoot)
      wheels.push({ root: wRoot, spin, radius, front, side, localX: xPos, localZ: zPos })
    }
  }

  /* ---------- contact shadow ---------- */
  const blob = new THREE.Mesh(
    new THREE.PlaneGeometry(2.75, 5.7),
    new THREE.MeshBasicMaterial({
      map: c.blob,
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

  const api: CarVisual = {
    root,
    lean,
    wheels,
    brakeMat,
    numberMat,
    setSteer(steerRad: number) {
      for (const w of wheels) {
        if (w.front) w.root.rotation.y = steerRad
      }
    },
    setBrake(amount: number) {
      brakeMat.emissiveIntensity = 1.35 + amount * 5.2
    },
    spinWheels(deltaDistance: number, lock: number) {
      for (const w of wheels) {
        const d = (deltaDistance / w.radius) * (1 - lock * 0.92)
        w.spin.rotation.x = (w.spin.rotation.x + d) % (Math.PI * 2)
      }
    },
    setDamage(damage: CarDamageVisual) {
      const o = clamp01(damage.overall)
      const sideWear = Math.max(clamp01(damage.left), clamp01(damage.right))
      const frontWear = clamp01(damage.front)

      // scuffed, scorched paint that loses its clearcoat as the chassis takes hits
      paint.color.copy(paintBase).lerp(scuffColor, o * 0.5 + sideWear * 0.1)
      paint.roughness = livery.roughness + o * 0.42 + sideWear * 0.08
      paint.clearcoat = 1 - o * 0.78
      paint.clearcoatRoughness = 0.035 + o * 0.62
      paint.envMapIntensity = 1.35 * (1 - o * 0.6)

      stripePaint.color.copy(stripeBase).lerp(scuffColor, o * 0.45)
      stripePaint.roughness = 0.24 + o * 0.4
      stripePaint.clearcoat = 1 - o * 0.72
      accentPaint.color.copy(accentBase).lerp(scuffColor, o * 0.35)
      accentPaint.roughness = 0.26 + o * 0.35

      // shattered windscreen: frosted glass plus visible crack lines
      const w = clamp01(damage.windshield)
      glass.color.copy(glassBase).lerp(scrubbedColor, w * 0.88)
      glass.roughness = 0.055 + w * 0.48 + o * 0.08
      glass.opacity = 0.94 + w * 0.05
      glass.envMapIntensity = 2.1 * (1 - w * 0.72)
      crackMat.opacity = clamp01((w - 0.03) * 1.35) * 0.95
      crackGroup.visible = crackMat.opacity > 0.02

      // dead or flickering headlights once the nose is caved in
      headMat.emissiveIntensity = 2.4 * (1 - frontWear * 0.9)
      headMat.color.copy(headBase).lerp(scuffColor, frontWear * 0.85)

      // bent suspension and damaged tyres knock the wheels out of alignment
      for (const w of wheels) {
        const camber = (clamp01(damage.suspension) * 0.15 + clamp01(damage.tires) * 0.07) * (w.front ? 1 : -1) * w.side
        w.root.rotation.z = camber
        w.root.position.y = w.radius * (1 - clamp01(damage.tires) * 0.065) - clamp01(damage.suspension) * 0.018
      }
    },
  }
  return api
}
