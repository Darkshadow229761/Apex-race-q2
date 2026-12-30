import * as THREE from 'three'
import { BOARD_VARIANTS, makeAsphaltTextures, makeBoardTexture, makeCheckerTexture, makeConcreteTexture, makeGravelTexture, makeGrassTexture } from './textures'
import { KERB_WIDTH, ROAD_HALF, clamp, lerp, mod } from './config'
import type { Track } from './Track'

export class BeamBuilder {
  private items: { p: THREE.Vector3; q: THREE.Quaternion; s: THREE.Vector3 }[] = []

  add(a: THREE.Vector3, b: THREE.Vector3, thick = 0.1, depth = thick) {
    const dir = new THREE.Vector3().subVectors(b, a)
    const len = dir.length()
    if (len < 1e-5) return
    dir.normalize()
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir)
    const p = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5)
    this.items.push({ p, q, s: new THREE.Vector3(thick, len, depth) })
  }

  addLine(points: THREE.Vector3[], thick = 0.1) {
    for (let i = 0; i < points.length - 1; i++) this.add(points[i], points[i + 1], thick)
  }

  build(material: THREE.Material, castShadow = true, receiveShadow = true) {
    const geo = new THREE.BoxGeometry(1, 1, 1)
    const mesh = new THREE.InstancedMesh(geo, material, this.items.length)
    const m = new THREE.Matrix4()
    this.items.forEach((it, i) => {
      m.compose(it.p, it.q, it.s)
      mesh.setMatrixAt(i, m)
    })
    mesh.instanceMatrix.needsUpdate = true
    mesh.castShadow = castShadow
    mesh.receiveShadow = receiveShadow
    return mesh
  }
}

interface MeshArrays {
  pos: number[]
  uv: number[]
  col: number[]
  idx: number[]
}

function newArrays(): MeshArrays {
  return { pos: [], uv: [], col: [], idx: [] }
}

function finishGeometry(a: MeshArrays, normals = true) {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(a.pos, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(a.uv, 2))
  if (a.col.length) g.setAttribute('color', new THREE.Float32BufferAttribute(a.col, 3))
  g.setIndex(a.idx)
  if (normals) g.computeVertexNormals()
  return g
}

function addQuad(
  a: MeshArrays,
  p0: THREE.Vector3,
  p1: THREE.Vector3,
  p2: THREE.Vector3,
  p3: THREE.Vector3,
  uvs: [number, number][],
  cols?: [number[], number[], number[], number[]],
) {
  const base = a.pos.length / 3
  for (const p of [p0, p1, p2, p3]) a.pos.push(p.x, p.y, p.z)
  for (const uv of uvs) a.uv.push(uv[0], uv[1])
  const c = cols ?? [
    [1, 1, 1],
    [1, 1, 1],
    [1, 1, 1],
    [1, 1, 1],
  ]
  for (const col of c) a.col.push(col[0], col[1], col[2])
  a.idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
}

export interface TrackSceneryHandles {
  group: THREE.Group
  startLightMats: THREE.MeshStandardMaterial[]
  setStartLights: (lit: number, glow?: number) => void
  /** 0..1: switches the asphalt to a glossy wet surface and reveals the reflective puddles. */
  setWetness: (wetness: number) => void
  /** Optional live cube probe texture so puddles reflect the nearby stands, lights and cars. */
  setPuddleEnvMap: (tex: THREE.Texture | null) => void
}

export function buildTrackScenery(track: Track, scene: THREE.Scene, anisotropy: number): TrackSceneryHandles {
  const group = new THREE.Group()
  group.name = 'circuit'
  const N = track.N
  const { points, fwdX, fwdZ, rx, rz, wallLeft, wallRight, runLeft, runRight, kerbLeft, kerbRight } = {
    points: track.points,
    fwdX: track.fwdX,
    fwdZ: track.fwdZ,
    rx: track.rx,
    rz: track.rz,
    wallLeft: track.wallLeft,
    wallRight: track.wallRight,
    runLeft: track.runoffLeft,
    runRight: track.runoffRight,
    kerbLeft: track.kerbLeft,
    kerbRight: track.kerbRight,
  }

  /* ------------------------------------------------------------ */
  /* Asphalt                                                       */
  /* ------------------------------------------------------------ */
  const asphalt = makeAsphaltTextures(anisotropy)
  const roadGeo = new THREE.BufferGeometry()
  const COLS = 10
  const roadPos: number[] = []
  const roadUv: number[] = []
  const roadCol: number[] = []
  const roadIdx: number[] = []
  for (let i = 0; i <= N; i++) {
    const ii = i % N
    const p = points[ii]
    const s = i === N ? track.length : track.dists[ii]
    for (let j = 0; j < COLS; j++) {
      const t = j / (COLS - 1)
      const lat = lerp(-ROAD_HALF, ROAD_HALF, t)
      const edge = Math.abs(t * 2 - 1)
      const crown = 0.035 * (1 - edge * edge) + 0.012
      roadPos.push(p.x + rx[ii] * lat, p.y + crown, p.z + rz[ii] * lat)
      // Preserve the original texel density across the widened surface.
      roadUv.push(lat / (ROAD_HALF * 1.02) + 100, s / 8.2 + 100)
      const shade = 0.82 + 0.18 * (1 - edge * edge * edge)
      roadCol.push(shade, shade, shade)
    }
  }
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < COLS - 1; j++) {
      const a = i * COLS + j
      const b = a + 1
      const c = a + COLS
      const d = c + 1
      roadIdx.push(a, c, b, b, c, d)
    }
  }
  roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(roadPos, 3))
  roadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(roadUv, 2))
  roadGeo.setAttribute('color', new THREE.Float32BufferAttribute(roadCol, 3))
  roadGeo.setIndex(roadIdx)
  roadGeo.computeVertexNormals()
  const roadMat = new THREE.MeshStandardMaterial({
    map: asphalt.map,
    roughnessMap: asphalt.roughnessMap,
    normalMap: asphalt.normalMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughness: 0.96,
    metalness: 0.04,
    vertexColors: true,
    envMapIntensity: 0.55,
  })
  const road = new THREE.Mesh(roadGeo, roadMat)
  road.receiveShadow = true
  road.name = 'asphalt'
  group.add(road)

  // painted racing line — a subtle, slightly darker rubbered-in band
  {
    const pos: number[] = []
    const idx: number[] = []
    const halfW = 1.85
    for (let i = 0; i <= N; i++) {
      const ii = i % N
      const p = points[ii]
      const center = track.racingLine[ii] * 0.72
      for (const off of [-halfW, halfW]) {
        const lat = center + off
        pos.push(p.x + rx[ii] * lat, p.y + 0.052, p.z + rz[ii] * lat)
      }
    }
    for (let i = 0; i < N; i++) {
      const a = i * 2
      idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3)
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setIndex(idx)
    g.computeVertexNormals()
    const m = new THREE.MeshStandardMaterial({
      color: 0x08090a,
      roughness: 0.58,
      metalness: 0.0,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
    const line = new THREE.Mesh(g, m)
    line.renderOrder = 1
    group.add(line)
  }

  // static rubber marks in braking zones / apexes
  {
    const a = newArrays()
    const rng = (() => {
      let s = 1337
      return () => {
        s = (s * 1664525 + 1013904223) >>> 0
        return s / 4294967296
      }
    })()
    for (let i = 4; i < N - 6; i += 3) {
      const k = Math.abs(track.curvature[i])
      const cornering = k > 0.012
      for (let m = 0; m < (cornering ? 5 : 1); m++) {
        if (rng() > (cornering ? 0.72 : 0.12)) continue
        const startI = i
        const len = 5 + Math.floor(rng() * 16)
        const curvSign = Math.sign(track.curvature[mod(startI + 5, N)]) || 1
        const lat = curvSign * (2.2 + rng() * 4.0) + (rng() - 0.5) * 1.5
        const width = 0.14 + rng() * 0.16
        const alpha = 0.1 + rng() * 0.16
        for (let k2 = 0; k2 < len; k2++) {
          const ia = (startI + k2) % N
          const ib = (ia + 1) % N
          const pa = points[ia]
          const pb = points[ib]
          const wave = Math.sin((k2 + m) * 0.6) * 0.35
          const la = lat + wave
          const lb = lat + Math.sin((k2 + 1 + m) * 0.6) * 0.35
          const p0 = new THREE.Vector3(pa.x + rx[ia] * (la - width), pa.y + 0.058, pa.z + rz[ia] * (la - width))
          const p1 = new THREE.Vector3(pa.x + rx[ia] * (la + width), pa.y + 0.058, pa.z + rz[ia] * (la + width))
          const p2 = new THREE.Vector3(pb.x + rx[ib] * (lb + width), pb.y + 0.058, pb.z + rz[ib] * (lb + width))
          const p3 = new THREE.Vector3(pb.x + rx[ib] * (lb - width), pb.y + 0.058, pb.z + rz[ib] * (lb - width))
          addQuad(a, p0, p1, p2, p3, [[0, 0], [0, 1], [1, 1], [1, 0]], [
            [alpha, alpha, alpha],
            [alpha, alpha, alpha],
            [alpha, alpha, alpha],
            [alpha, alpha, alpha],
          ])
        }
      }
    }
    const m = new THREE.MeshBasicMaterial({
      color: 0x070708,
      vertexColors: true,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
    const marks = new THREE.Mesh(finishGeometry(a, false), m)
    marks.renderOrder = 2
    group.add(marks)
  }

  /* ------------------------------------------------------------ */
  /* Rain puddles (shown only when the track is wet)               */
  /* ------------------------------------------------------------ */
  const puddleMat = new THREE.MeshPhysicalMaterial({
    color: 0x0b1017,
    roughness: 0.035,
    metalness: 0.0,
    clearcoat: 1,
    clearcoatRoughness: 0.025,
    envMapIntensity: 1.75,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  })
  const puddleGroup = new THREE.Group()
  puddleGroup.name = 'puddles'
  puddleGroup.visible = false
  {
    const rng = (() => {
      let s = 4242
      return () => {
        s = (s * 1664525 + 1013904223) >>> 0
        return s / 4294967296
      }
    })()
    const SEG = 14
    const pos: number[] = []
    const idx: number[] = []
    const PUDDLES = 46
    for (let n = 0; n < PUDDLES; n++) {
      const s = rng() * track.length
      const rl = 1.0 + rng() * 1.9 // lateral radius
      const rs = 1.7 + rng() * 3.4 // along-track radius
      const maxLat = Math.max(0.4, ROAD_HALF - 1.3 - rl)
      const lat = (rng() * 2 - 1) * maxLat
      const crown = 0.035 * (1 - clamp(Math.abs(lat) / ROAD_HALF, 0, 1) ** 2) + 0.03
      const base = pos.length / 3
      for (let k = 0; k < SEG; k++) {
        const a = (k / SEG) * Math.PI * 2
        const wob = 0.84 + 0.16 * Math.sin(a * 3 + n * 1.7)
        const dLat = Math.cos(a) * rl * wob
        const dAlong = Math.sin(a) * rs * wob
        // Sample the track frame at each point so the puddle bends with the road surface.
        const p = track.pointAt(s + dAlong, lat + dLat)
        pos.push(p.x, p.y + crown, p.z)
      }
      for (let k = 1; k < SEG - 1; k++) idx.push(base, base + k, base + k + 1)
    }
    const pg = new THREE.BufferGeometry()
    pg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    pg.setIndex(idx)
    pg.computeVertexNormals()
    const puddleMesh = new THREE.Mesh(pg, puddleMat)
    puddleMesh.renderOrder = 3
    puddleMesh.receiveShadow = true
    puddleMesh.name = 'puddle-sheet'
    puddleGroup.add(puddleMesh)
  }
  group.add(puddleGroup)

  /* ------------------------------------------------------------ */
  /* White edge lines                                              */
  /* ------------------------------------------------------------ */
  {
    const a = newArrays()
    for (const side of [-1, 1]) {
      const w = 0.16
      const latIn = side * (ROAD_HALF - 0.42)
      const latOut = side * (ROAD_HALF - 0.42 + w)
      for (let i = 0; i < N; i++) {
        const ia = i
        const ib = (i + 1) % N
        const pa = points[ia]
        const pb = points[ib]
        const p0 = new THREE.Vector3(pa.x + rx[ia] * latIn, pa.y + 0.06, pa.z + rz[ia] * latIn)
        const p1 = new THREE.Vector3(pa.x + rx[ia] * latOut, pa.y + 0.06, pa.z + rz[ia] * latOut)
        const p2 = new THREE.Vector3(pb.x + rx[ib] * latOut, pb.y + 0.06, pb.z + rz[ib] * latOut)
        const p3 = new THREE.Vector3(pb.x + rx[ib] * latIn, pb.y + 0.06, pb.z + rz[ib] * latIn)
        addQuad(a, p0, p1, p2, p3, [[0, 0], [0, 1], [1, 1], [1, 0]])
      }
    }
    const g = finishGeometry(a)
    const m = new THREE.MeshStandardMaterial({
      color: 0xe8e3d6,
      roughness: 0.72,
      metalness: 0.0,
      side: THREE.DoubleSide,
      vertexColors: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
    // vertex colors default to 1 so the material colour is used
    g.deleteAttribute('color')
    const mesh = new THREE.Mesh(g, m)
    mesh.receiveShadow = true
    group.add(mesh)
  }

  /* ------------------------------------------------------------ */
  /* Kerbs                                                         */
  /* ------------------------------------------------------------ */
  {
    const a = newArrays()
    const red = new THREE.Color(0xc32329)
    const white = new THREE.Color(0xece7dc)
    for (const side of [-1, 1]) {
      const flags = side > 0 ? kerbRight : kerbLeft
      for (let i = 0; i < N; i++) {
        const ia = i
        const ib = (i + 1) % N
        if (!flags[ia] && !flags[ib]) continue
        const pa = points[ia]
        const pb = points[ib]
        const wA = flags[ia] ? KERB_WIDTH : 0
        const wB = flags[ib] ? KERB_WIDTH : 0
        const p0 = new THREE.Vector3(pa.x + rx[ia] * side * (ROAD_HALF - 0.05), pa.y + 0.056, pa.z + rz[ia] * side * (ROAD_HALF - 0.05))
        const p1 = new THREE.Vector3(pa.x + rx[ia] * side * (ROAD_HALF + wA), pa.y + 0.095, pa.z + rz[ia] * side * (ROAD_HALF + wA))
        const p2 = new THREE.Vector3(pb.x + rx[ib] * side * (ROAD_HALF + wB), pb.y + 0.095, pb.z + rz[ib] * side * (ROAD_HALF + wB))
        const p3 = new THREE.Vector3(pb.x + rx[ib] * side * (ROAD_HALF - 0.05), pb.y + 0.056, pb.z + rz[ib] * side * (ROAD_HALF - 0.05))
        if (side < 0) {
          // keep winding consistent
          addQuad(a, p1, p0, p3, p2, [[0, 0], [1, 0], [1, 1], [0, 1]], [
            red.toArray(), red.toArray(), white.toArray(), white.toArray(),
          ])
        } else {
          addQuad(a, p0, p1, p2, p3, [[0, 0], [1, 0], [1, 1], [0, 1]], [
            white.toArray(), red.toArray(), red.toArray(), white.toArray(),
          ])
        }
        // recolour per cell: alternate every ~2.4 m
        const cell = Math.floor((ia * track.spacing) / 2.4) % 2
        const c1 = cell === 0 ? red : white
        const c2 = cell === 0 ? red : white
        const colStart = a.col.length - 12
        a.col[colStart] = c1.r
        a.col[colStart + 1] = c1.g
        a.col[colStart + 2] = c1.b
        a.col[colStart + 3] = c1.r
        a.col[colStart + 4] = c1.g
        a.col[colStart + 5] = c1.b
        a.col[colStart + 6] = c2.r
        a.col[colStart + 7] = c2.g
        a.col[colStart + 8] = c2.b
        a.col[colStart + 9] = c2.r
        a.col[colStart + 10] = c2.g
        a.col[colStart + 11] = c2.b
      }
    }
    const g = finishGeometry(a)
    const m = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.66,
      metalness: 0.02,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
    const mesh = new THREE.Mesh(g, m)
    mesh.receiveShadow = true
    group.add(mesh)
  }

  /* ------------------------------------------------------------ */
  /* Grass shoulders + gravel traps                                */
  /* ------------------------------------------------------------ */
  const grassTex = makeGrassTexture(anisotropy)
  grassTex.repeat.set(1, 1)
  const gravelTex = makeGravelTexture(anisotropy)

  {
    // grass verge under everything
    const a = newArrays()
    const ROWS = 4
    for (const side of [-1, 1]) {
      const base = a.pos.length / 3
      for (let i = 0; i <= N; i++) {
        const ii = i % N
        const p = points[ii]
        const kerb = (side > 0 ? kerbRight[ii] : kerbLeft[ii]) === 1
        const inner = ROAD_HALF + (kerb ? KERB_WIDTH - 0.02 : 0.0)
        const runoff = side > 0 ? runRight[ii] : runLeft[ii]
        const outer = inner + runoff + 0.3
        const s = i === N ? track.length : track.dists[ii]
        for (let r = 0; r < ROWS; r++) {
          const t = r / (ROWS - 1)
          const lat = side * lerp(inner, outer, t)
          const y = p.y - 0.006 - 0.025 * t - 0.2 * t * t
          a.pos.push(p.x + rx[ii] * lat, y, p.z + rz[ii] * lat)
          a.uv.push(lat / 5.2, s / 5.2)
          const v = 0.86 + 0.14 * Math.sin(ii * 0.17 + side * 2.1) * Math.sin(ii * 0.053)
          const dry = clamp(t * 0.5 + 0.25 * Math.sin(ii * 0.11), 0, 1)
          if (side > 0) {
            a.col.push(lerp(0.9, 1.06, dry) * v, v, lerp(0.8, 0.9, dry) * v)
          } else {
            a.col.push(v, lerp(0.95, 1.05, dry) * v, v * 0.82)
          }
        }
      }
      for (let i = 0; i < N; i++) {
        for (let r = 0; r < ROWS - 1; r++) {
          const q0 = base + i * ROWS + r
          const q1 = q0 + 1
          const q2 = base + (i + 1) * ROWS + r
          const q3 = q2 + 1
          if (side > 0) a.idx.push(q0, q2, q1, q1, q2, q3)
          else a.idx.push(q0, q1, q2, q1, q3, q2)
        }
      }
    }
    const g = finishGeometry(a)
    const m = new THREE.MeshStandardMaterial({
      map: grassTex,
      color: 0x879757,
      vertexColors: true,
      roughness: 0.97,
      metalness: 0,
      envMapIntensity: 0.4,
    })
    const mesh = new THREE.Mesh(g, m)
    mesh.receiveShadow = true
    mesh.name = 'verge'
    group.add(mesh)
  }

  {
    // gravel run-off (slightly above the verge)
    const a = newArrays()
    const ROWS = 3
    for (const side of [-1, 1]) {
      const flags = side > 0 ? track.gravelRight : track.gravelLeft
      for (let i = 0; i < N; i++) {
        const ia = i
        const ib = (i + 1) % N
        if (!flags[ia] && !flags[ib]) continue
        const pa = points[ia]
        const pb = points[ib]
        const runA = (side > 0 ? runRight[ia] : runLeft[ia]) + 0.05
        const runB = (side > 0 ? runRight[ib] : runLeft[ib]) + 0.05
        const innerA = ROAD_HALF + KERB_WIDTH - 0.02
        const innerB = ROAD_HALF + KERB_WIDTH - 0.02
        const base = a.pos.length / 3
        for (let r = 0; r < ROWS; r++) {
          const t = r / (ROWS - 1)
          const latA = side * lerp(innerA, innerA + runA, t)
          const latB = side * lerp(innerB, innerB + runB, t)
          const sA = track.dists[ia]
          const sB = ia === N - 1 ? track.length : track.dists[ib]
          const yA = pa.y - 0.004 - 0.025 * t - 0.2 * t * t + 0.012
          const yB = pb.y - 0.004 - 0.025 * t - 0.2 * t * t + 0.012
          a.pos.push(pa.x + rx[ia] * latA, yA, pa.z + rz[ia] * latA)
          a.pos.push(pb.x + rx[ib] * latB, yB, pb.z + rz[ib] * latB)
          a.uv.push(latA / 3.4, sA / 3.4, latB / 3.4, sB / 3.4)
          a.col.push(1, 1, 1, 1, 1, 1)
        }
        for (let r = 0; r < ROWS - 1; r++) {
          const q0 = base + r * 2
          const q1 = q0 + 1
          const q2 = q0 + 2
          const q3 = q0 + 3
          if (side > 0) a.idx.push(q0, q1, q2, q1, q3, q2)
          else a.idx.push(q0, q2, q1, q1, q2, q3)
        }
      }
    }
    const g = finishGeometry(a)
    const m = new THREE.MeshStandardMaterial({
      map: gravelTex,
      color: 0xd6c4a2,
      vertexColors: true,
      roughness: 0.98,
      metalness: 0,
      side: THREE.DoubleSide,
      envMapIntensity: 0.35,
    })
    const mesh = new THREE.Mesh(g, m)
    mesh.receiveShadow = true
    mesh.name = 'gravel'
    group.add(mesh)
  }

  /* ------------------------------------------------------------ */
  /* Concrete barriers                                             */
  /* ------------------------------------------------------------ */
  const concreteTex = makeConcreteTexture(anisotropy)
  {
    const a = newArrays()
    const ROWS = 4 // inner bottom, inner top, outer top, outer bottom
    const concreteCol = new THREE.Color(0xcfcbc2)
    const redCol = new THREE.Color(0xc22a2b)
    const whiteCol = new THREE.Color(0xe9e4d9)
    for (const side of [-1, 1]) {
      const base = a.pos.length / 3
      for (let i = 0; i <= N; i++) {
        const ii = i % N
        const p = points[ii]
        const wallLat = side * ((side > 0 ? wallRight[ii] : wallLeft[ii]) + 0.05)
        const thickness = 0.34
        const innerLat = wallLat - side * thickness * 0.5
        const outerLat = wallLat + side * thickness * 0.5
        const yb = p.y - 0.24
        const yt = p.y + 1.02
        const s = i === N ? track.length : track.dists[ii]
        const inCorner = (side > 0 ? kerbRight[ii] : kerbLeft[ii]) === 1
        const block = Math.floor(s / 3.4) % 2
        const baseCol = inCorner ? (block === 0 ? redCol : whiteCol) : concreteCol
        const shade = 0.9 + 0.1 * Math.sin(ii * 0.31)
        const color = [baseCol.r * shade, baseCol.g * shade, baseCol.b * shade]
        const coords: [number, number, number][] = [
          [p.x + rx[ii] * innerLat, yb, p.z + rz[ii] * innerLat],
          [p.x + rx[ii] * innerLat, yt, p.z + rz[ii] * innerLat],
          [p.x + rx[ii] * outerLat, yt, p.z + rz[ii] * outerLat],
          [p.x + rx[ii] * outerLat, yb, p.z + rz[ii] * outerLat],
        ]
        coords.forEach((c, k) => {
          a.pos.push(c[0], c[1], c[2])
          a.uv.push(s / 3.2, k === 0 || k === 3 ? 0 : k === 1 ? 1.05 : 1.2)
          a.col.push(color[0], color[1], color[2])
        })
      }
      for (let i = 0; i < N; i++) {
        for (let r = 0; r < ROWS - 1; r++) {
          const q0 = base + i * ROWS + r
          const q1 = q0 + 1
          const q2 = base + (i + 1) * ROWS + r
          const q3 = q2 + 1
          if (side > 0) a.idx.push(q0, q1, q2, q1, q3, q2)
          else a.idx.push(q0, q2, q1, q1, q2, q3)
        }
      }
    }
    const g = finishGeometry(a, false)
    const m = new THREE.MeshStandardMaterial({
      map: concreteTex,
      vertexColors: true,
      roughness: 0.84,
      metalness: 0.02,
      flatShading: true,
      envMapIntensity: 0.45,
    })
    g.computeVertexNormals()
    if ((g.attributes.normal as THREE.BufferAttribute).count === a.pos.length / 3) {
      // computeVertexNormals on non-indexed-ready data needs index; fall back to flat shading
    }
    const mesh = new THREE.Mesh(g, m)
    mesh.castShadow = true
    mesh.receiveShadow = true
    mesh.name = 'barriers'
    group.add(mesh)
  }

  /* ------------------------------------------------------------ */
  /* Tyre stacks at corner exits / run-off                         */
  /* ------------------------------------------------------------ */
  {
    const matrices: THREE.Matrix4[] = []
    const colors: THREE.Color[] = []
    const tireGeo = new THREE.TorusGeometry(0.42, 0.155, 8, 16)
    tireGeo.rotateX(Math.PI / 2)
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.86, metalness: 0.0 })
    const red = new THREE.Color(0xb32328)
    const white = new THREE.Color(0xe7e2d7)
    const black = new THREE.Color(0x17181a)
    for (const side of [-1, 1]) {
      for (let i = 8; i < N; i += 7) {
        const k = Math.abs(track.curvature[i])
        if (k < 0.011) continue
        const outside = side > 0 ? !(track.curvature[i] > 0) : track.curvature[i] > 0
        if (!outside) continue
        const wallLat = (side > 0 ? wallRight[i] : wallLeft[i]) + 0.78
        const p = points[i]
        const x = p.x + rx[i] * side * wallLat
        const z = p.z + rz[i] * side * wallLat
        const painted = Math.floor(i / 7) % 2 === 0
        const yaw = Math.atan2(fwdX[i], fwdZ[i]) + (i % 3) * 0.15
        for (let stack = 0; stack < 3; stack++) {
          const m = new THREE.Matrix4()
          const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw + stack * 1.1, 0))
          m.compose(new THREE.Vector3(x, p.y - 0.06 + stack * 0.29, z), q, new THREE.Vector3(1, 1, 1))
          matrices.push(m)
          colors.push(painted ? red : white)
          const m2 = m.clone()
          m2.compose(new THREE.Vector3(x + rx[i] * side * 0.9, p.y - 0.08 + stack * 0.29, z + rz[i] * side * 0.9), q, new THREE.Vector3(1, 1, 1))
          matrices.push(m2)
          colors.push(painted ? white : (stack === 2 ? black : red))
        }
      }
    }
    const inst = new THREE.InstancedMesh(tireGeo, mat, matrices.length)
    matrices.forEach((m, i) => {
      inst.setMatrixAt(i, m)
      inst.setColorAt(i, colors[i])
    })
    inst.instanceMatrix.needsUpdate = true
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true
    inst.castShadow = true
    inst.receiveShadow = true
    inst.name = 'tyre-stacks'
    group.add(inst)
  }

  /* ------------------------------------------------------------ */
  /* Sponsor boards                                                */
  /* ------------------------------------------------------------ */
  const boardTextures = BOARD_VARIANTS.map((v) => makeBoardTexture(v))
  const boardMats = boardTextures.map(
    (t) =>
      new THREE.MeshStandardMaterial({
        map: t,
        emissiveMap: t,
        emissive: 0xffffff,
        emissiveIntensity: 0.22,
        roughness: 0.58,
        metalness: 0.08,
        side: THREE.DoubleSide,
      }),
  )
  {
    const boardGeo = new THREE.PlaneGeometry(7.0, 1.48)
    const backMat = new THREE.MeshStandardMaterial({ color: 0x24272b, roughness: 0.7, metalness: 0.4 })
    let order = 0
    for (let i = 0; i < N; i += 17) {
      const s = i * track.spacing
      const nearLine = s < 34 || s > track.length - 24
      const side = (Math.floor(i / 17) % 2 === 0 ? 1 : -1) as 1 | -1
      const p = points[i]
      const wallLat = side > 0 ? wallRight[i] : wallLeft[i]
      const lat = side * (wallLat + 0.64)
      const y = p.y + 1.02 + 0.74
      const variant = nearLine ? 0 : (order * 3 + (i % 5)) % boardMats.length
      order++
      const mat = boardMats[variant]
      const mesh = new THREE.Mesh(boardGeo, mat)
      // face toward the circuit
      const nx = -rx[i] * side
      const nz = -rz[i] * side
      mesh.position.set(p.x + rx[i] * lat, y, p.z + rz[i] * lat)
      mesh.rotation.y = Math.atan2(nx, nz)
      mesh.castShadow = false
      group.add(mesh)
      // slim frame / rear panel
      const frame = new THREE.Mesh(new THREE.BoxGeometry(7.12, 1.56, 0.05), backMat)
      frame.position.copy(mesh.position).addScaledVector(new THREE.Vector3(nx, 0, nz), -0.04)
      frame.rotation.y = mesh.rotation.y
      frame.castShadow = true
      group.add(frame)
      // support legs
      for (const off of [-2.6, 2.6]) {
        const leg = new THREE.Mesh(
          new THREE.BoxGeometry(0.1, 1.35, 0.1),
          new THREE.MeshStandardMaterial({ color: 0x363a3f, roughness: 0.5, metalness: 0.7 }),
        )
        const tx = fwdX[i] * off
        const tz = fwdZ[i] * off
        leg.position.set(mesh.position.x + tx, p.y + 0.42, mesh.position.z + tz)
        group.add(leg)
      }
    }
  }

  /* ------------------------------------------------------------ */
  /* Start / finish line and grid boxes                            */
  /* ------------------------------------------------------------ */
  const checkerTex = makeCheckerTexture(14, 3)
  {
    const pt = track.pointAt(0)
    const a = newArrays()
    const halfLen = 1.35
    const pts = (s: number, lat: number) => {
      const p = track.pointAt(s)
      return new THREE.Vector3(p.x + p.rx * lat, p.y + 0.064, p.z + p.rz * lat)
    }
    addQuad(
      a,
      pts(-halfLen, -ROAD_HALF + 0.1),
      pts(-halfLen, ROAD_HALF - 0.1),
      pts(halfLen, ROAD_HALF - 0.1),
      pts(halfLen, -ROAD_HALF + 0.1),
      [[0, 0], [1, 0], [1, 1], [0, 1]],
    )
    const g = finishGeometry(a)
    g.deleteAttribute('color')
    const m = new THREE.MeshStandardMaterial({
      map: checkerTex,
      roughness: 0.72,
      metalness: 0.0,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    })
    const line = new THREE.Mesh(g, m)
    line.receiveShadow = true
    group.add(line)
    void pt
  }

  // grid slot brackets + numbers
  {
    const a = newArrays()
    const gridMat = new THREE.MeshStandardMaterial({
      color: 0xe7e2d6,
      roughness: 0.75,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    })
    for (let slot = 0; slot < 7; slot++) {
      const gs = track.gridSlot(slot)
      const quad = (s0: number, s1: number, l0: number, l1: number) => {
        const p = (s: number, l: number) => {
          const q = track.pointAt(s)
          return new THREE.Vector3(q.x + q.rx * l, q.y + 0.062, q.z + q.rz * l)
        }
        addQuad(
          a,
          p(s0, l0),
          p(s0, l1),
          p(s1, l1),
          p(s1, l0),
          [[0, 0], [1, 0], [1, 1], [0, 1]],
        )
      }
      const front = gs.s + 1.9
      // front bar and two side bars forming an open box
      quad(front, front + 0.14, gs.lateral - 1.15, gs.lateral + 1.15)
      quad(gs.s - 0.9, front, gs.lateral - 1.15, gs.lateral - 1.01)
      quad(gs.s - 0.9, front, gs.lateral + 1.01, gs.lateral + 1.15)
    }
    const g = finishGeometry(a)
    g.deleteAttribute('color')
    const mesh = new THREE.Mesh(g, gridMat)
    mesh.receiveShadow = true
    group.add(mesh)
  }

  /* ------------------------------------------------------------ */
  /* Start gantry                                                  */
  /* ------------------------------------------------------------ */
  const startLightMats: THREE.MeshStandardMaterial[] = []
  {
    const gantry = new THREE.Group()
    const p0 = track.pointAt(0)
    gantry.position.set(p0.x, p0.y, p0.z)
    gantry.rotation.y = Math.atan2(p0.fwdX, p0.fwdZ)

    const steel = new THREE.MeshStandardMaterial({ color: 0x22262b, roughness: 0.42, metalness: 0.82 })
    const bb = new BeamBuilder()
    const X = ROAD_HALF + 3.6
    for (const sx of [-X, X]) {
      // tower: 4 legs + rungs + diagonals
      const c = 0.34
      for (const ox of [-c, c]) {
        for (const oz of [-c, c]) {
          bb.add(new THREE.Vector3(sx + ox, -0.4, oz), new THREE.Vector3(sx + ox, 9.55, oz), 0.12)
        }
      }
      for (let y = 0.6; y < 9.3; y += 1.15) {
        bb.add(new THREE.Vector3(sx - c, y, -c), new THREE.Vector3(sx + c, y, -c), 0.07)
        bb.add(new THREE.Vector3(sx - c, y, c), new THREE.Vector3(sx + c, y, c), 0.07)
        bb.add(new THREE.Vector3(sx - c, y, -c), new THREE.Vector3(sx - c, y, c), 0.07)
        bb.add(new THREE.Vector3(sx + c, y, -c), new THREE.Vector3(sx + c, y, c), 0.07)
        const y2 = y + 1.15
        bb.add(new THREE.Vector3(sx - c, y, -c), new THREE.Vector3(sx + c, y2, -c), 0.055)
        bb.add(new THREE.Vector3(sx + c, y, c), new THREE.Vector3(sx - c, y2, c), 0.055)
      }
    }
    // truss spanning the circuit
    const yB = 6.85
    const yT = 9.0
    for (const oz of [-0.34, 0.34]) {
      bb.add(new THREE.Vector3(-X, yB, oz), new THREE.Vector3(X, yB, oz), 0.13)
      bb.add(new THREE.Vector3(-X, yT, oz), new THREE.Vector3(X, yT, oz), 0.13)
      for (let x = -X; x < X - 0.1; x += 1.9) {
        bb.add(new THREE.Vector3(x, yB, oz), new THREE.Vector3(x, yT, oz), 0.065)
        bb.add(new THREE.Vector3(x, yB, oz), new THREE.Vector3(x + 1.9, yT, oz), 0.06)
      }
    }
    for (let x = -X; x <= X + 0.01; x += 1.5) {
      bb.add(new THREE.Vector3(x, yB, -0.34), new THREE.Vector3(x, yB, 0.34), 0.06)
      bb.add(new THREE.Vector3(x, yT, -0.34), new THREE.Vector3(x, yT, 0.34), 0.06)
    }
    // light pod hangers
    for (let k = -2; k <= 2; k++) {
      bb.add(new THREE.Vector3(k * 1.9, yB, 0), new THREE.Vector3(k * 1.9, 7.55, 0), 0.07)
    }
    const truss = bb.build(steel, true, true)
    gantry.add(truss)

    // concrete plinths
    const plinthMat = new THREE.MeshStandardMaterial({ color: 0x8f8c86, roughness: 0.9, metalness: 0.0 })
    for (const sx of [-X, X]) {
      const plinth = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.0, 1.5), plinthMat)
      plinth.position.set(sx, 0.0, 0)
      plinth.castShadow = true
      plinth.receiveShadow = true
      gantry.add(plinth)
    }

    // header panels on both faces
    const bannerTex = boardTextures[0]
    const bannerMat = new THREE.MeshStandardMaterial({
      map: bannerTex,
      emissiveMap: bannerTex,
      emissive: 0xffffff,
      emissiveIntensity: 0.3,
      roughness: 0.55,
      metalness: 0.1,
    })
    const panelGeo = new THREE.PlaneGeometry(9.2, 2.02)
    const frontPanel = new THREE.Mesh(panelGeo, bannerMat)
    frontPanel.position.set(0, 8.1, -0.43)
    frontPanel.rotation.y = Math.PI
    gantry.add(frontPanel)
    const backPanel = new THREE.Mesh(panelGeo, bannerMat)
    backPanel.position.set(0, 8.1, 0.43)
    gantry.add(backPanel)
    const panelBacking = new THREE.Mesh(
      new THREE.BoxGeometry(9.35, 2.16, 0.12),
      new THREE.MeshStandardMaterial({ color: 0x101214, roughness: 0.6, metalness: 0.4 }),
    )
    panelBacking.position.set(0, 8.1, 0)
    panelBacking.castShadow = true
    gantry.add(panelBacking)

    // five start-light pods
    const podGeo = new THREE.BoxGeometry(0.62, 1.28, 0.22)
    const podMat = new THREE.MeshStandardMaterial({ color: 0x0c0d0f, roughness: 0.45, metalness: 0.5 })
    const lampGeo = new THREE.CircleGeometry(0.155, 24)
    const glowGeo = new THREE.CircleGeometry(0.2, 24)
    for (let k = 0; k < 5; k++) {
      const x = (k - 2) * 1.9
      const pod = new THREE.Mesh(podGeo, podMat)
      pod.position.set(x, 6.48, -0.12)
      pod.castShadow = true
      gantry.add(pod)
      const mat = new THREE.MeshStandardMaterial({
        color: 0x260505,
        emissive: 0xff1a12,
        emissiveIntensity: 0.03,
        roughness: 0.3,
        metalness: 0.1,
      })
      startLightMats.push(mat)
      for (const oy of [-0.3, 0.3]) {
        const lamp = new THREE.Mesh(lampGeo, mat)
        lamp.position.set(x, 6.48 + oy, -0.24)
        lamp.rotation.y = Math.PI
        gantry.add(lamp)
        const halo = new THREE.Mesh(glowGeo, mat)
        halo.position.set(x, 6.48 + oy, -0.238)
        halo.rotation.y = Math.PI
        halo.scale.setScalar(1.02)
        // halo shares the lamp material, giving a soft doubled bloom core
        gantry.add(halo)
      }
    }
    group.add(gantry)
  }

  /* ------------------------------------------------------------ */
  /* Footbridge landmark                                           */
  /* ------------------------------------------------------------ */
  {
    const sBridge = track.length * 0.455
    const pb = track.pointAt(sBridge)
    const bridge = new THREE.Group()
    bridge.position.set(pb.x, pb.y, pb.z)
    bridge.rotation.y = Math.atan2(pb.fwdX, pb.fwdZ)
    const steel = new THREE.MeshStandardMaterial({ color: 0x2b3036, roughness: 0.45, metalness: 0.78 })
    const deckMat = new THREE.MeshStandardMaterial({ color: 0x777b80, roughness: 0.8, metalness: 0.1 })
    const bb = new BeamBuilder()
    const X = ROAD_HALF + 4.6
    const yDeck = 6.35
    for (const sx of [-X, X]) {
      for (const ox of [-0.34, 0.34]) {
        for (const oz of [-1.35, 1.35]) {
          bb.add(new THREE.Vector3(sx + ox, -0.5, oz), new THREE.Vector3(sx + ox, yDeck + 2.0, oz), 0.12)
        }
      }
      for (let y = 0.7; y < yDeck + 1.8; y += 1.25) {
        bb.add(new THREE.Vector3(sx - 0.34, y, -1.35), new THREE.Vector3(sx + 0.34, y, -1.35), 0.07)
        bb.add(new THREE.Vector3(sx - 0.34, y, 1.35), new THREE.Vector3(sx + 0.34, y, 1.35), 0.07)
        bb.add(new THREE.Vector3(sx - 0.34, y, -1.35), new THREE.Vector3(sx + 0.34, y + 1.25, -1.35), 0.055)
      }
    }
    // side trusses
    for (const oz of [-1.38, 1.38]) {
      bb.add(new THREE.Vector3(-X, yDeck + 0.1, oz), new THREE.Vector3(X, yDeck + 0.1, oz), 0.12)
      bb.add(new THREE.Vector3(-X, yDeck + 1.85, oz), new THREE.Vector3(X, yDeck + 1.85, oz), 0.1)
      for (let x = -X; x < X - 0.1; x += 2.1) {
        bb.add(new THREE.Vector3(x, yDeck + 0.1, oz), new THREE.Vector3(x, yDeck + 1.85, oz), 0.06)
        bb.add(new THREE.Vector3(x, yDeck + 0.1, oz), new THREE.Vector3(x + 2.1, yDeck + 1.85, oz), 0.055)
      }
    }
    bridge.add(bb.build(steel, true, true))
    const deck = new THREE.Mesh(new THREE.BoxGeometry(X * 2, 0.28, 3.0), deckMat)
    deck.position.set(0, yDeck - 0.08, 0)
    deck.castShadow = true
    deck.receiveShadow = true
    bridge.add(deck)

    // hanging banner facing approaching traffic
    const bannerVariant = { bg: '#0d0f11', fg: '#f2efe8', accent: '#ff4a1c', text: 'VALE CIRCUIT', sub: 'LIGURIA · ITALIA', style: 'solid' as const }
    const bannerTex = makeBoardTexture(bannerVariant)
    const bannerMat = new THREE.MeshStandardMaterial({
      map: bannerTex,
      emissiveMap: bannerTex,
      emissive: 0xffffff,
      emissiveIntensity: 0.25,
      roughness: 0.6,
      side: THREE.DoubleSide,
    })
    const banner = new THREE.Mesh(new THREE.PlaneGeometry(8.6, 1.9), bannerMat)
    banner.position.set(0, yDeck - 1.42, -0.9)
    banner.rotation.y = Math.PI
    bridge.add(banner)
    const bannerBack = new THREE.Mesh(new THREE.PlaneGeometry(8.6, 1.9), bannerMat)
    bannerBack.position.set(0, yDeck - 1.42, 0.9)
    bridge.add(bannerBack)
    const bannerBar = new THREE.Mesh(new THREE.BoxGeometry(8.8, 2.02, 0.1), steel)
    bannerBar.position.set(0, yDeck - 1.42, 0)
    bridge.add(bannerBar)
    group.add(bridge)
  }

  /* ------------------------------------------------------------ */
  /* Marshal posts & flag poles                                    */
  /* ------------------------------------------------------------ */
  {
    const poleMat = new THREE.MeshStandardMaterial({ color: 0xb7bbbf, roughness: 0.35, metalness: 0.8 })
    const hutMat = new THREE.MeshStandardMaterial({ color: 0xe5e1d8, roughness: 0.75, metalness: 0.05 })
    const roofMat = new THREE.MeshStandardMaterial({ color: 0xce4424, roughness: 0.65, metalness: 0.1 })
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x1c2a33, roughness: 0.12, metalness: 0.65, envMapIntensity: 1.3 })
    const poleGeo = new THREE.CylinderGeometry(0.045, 0.055, 6.4, 8)
    const flagGeo = new THREE.PlaneGeometry(1.35, 0.82, 6, 3)
    const flagMat = new THREE.MeshStandardMaterial({ color: 0xff4a1c, roughness: 0.85, side: THREE.DoubleSide })
    const flagMat2 = new THREE.MeshStandardMaterial({ color: 0xe9e4da, roughness: 0.85, side: THREE.DoubleSide })
    const marshals = [0.09, 0.2, 0.34, 0.46, 0.585, 0.7, 0.835, 0.945]
    marshals.forEach((frac, idx) => {
      const s = frac * track.length
      const i = Math.floor((s / track.length) * N) % N
      const side = idx % 2 === 0 ? -1 : 1
      const p = points[i]
      const wallLat = side > 0 ? wallRight[i] : wallLeft[i]
      const lat = side * (wallLat + 2.1)
      const x = p.x + rx[i] * lat
      const z = p.z + rz[i] * lat
      const y = p.y - 0.2
      const groupM = new THREE.Group()
      groupM.position.set(x, y, z)
      groupM.rotation.y = Math.atan2(fwdX[i], fwdZ[i])
      // marshal hut
      const hut = new THREE.Mesh(new THREE.BoxGeometry(1.9, 2.1, 1.7), hutMat)
      hut.position.y = 1.05
      hut.castShadow = true
      hut.receiveShadow = true
      groupM.add(hut)
      const win = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.72, 0.04), glassMat)
      win.position.set(0, 1.42, 0.86)
      groupM.add(win)
      const roof = new THREE.Mesh(new THREE.BoxGeometry(2.25, 0.13, 2.05), roofMat)
      roof.position.y = 2.16
      roof.rotation.x = -0.08
      roof.castShadow = true
      groupM.add(roof)
      // pole and flag
      const pole = new THREE.Mesh(poleGeo, poleMat)
      pole.position.set(1.5, 3.1, 0.4)
      pole.castShadow = true
      groupM.add(pole)
      const flag = new THREE.Mesh(flagGeo, idx % 2 === 0 ? flagMat : flagMat2)
      flag.position.set(1.5 + 0.72, 5.75, 0.4)
      flag.rotation.y = Math.PI / 2
      groupM.add(flag)
      group.add(groupM)
    })
  }

  scene.add(group)

  function setStartLights(lit: number, glow = 1) {
    startLightMats.forEach((mat, i) => {
      const on = i < lit
      mat.emissiveIntensity = on ? 7.5 * glow : 0.02
      mat.color.setHex(on ? 0x5a0603 : 0x220404)
    })
  }
  setStartLights(0)

  function setWetness(w: number) {
    const wet = clamp(w, 0, 1)
    // Dry tarmac is matte; rain lowers roughness, darkens the albedo and lifts environment reflections.
    roadMat.roughness = lerp(0.96, 0.52, wet)
    roadMat.metalness = lerp(0.04, 0.08, wet)
    roadMat.envMapIntensity = lerp(0.55, 0.8, wet)
    roadMat.normalScale.set(lerp(0.55, 0.12, wet), lerp(0.55, 0.12, wet))
    roadMat.color.setScalar(lerp(1, 0.7, wet))
    puddleGroup.visible = wet > 0.04
    puddleMat.opacity = 0.82 * wet
  }

  function setPuddleEnvMap(tex: THREE.Texture | null) {
    if (puddleMat.envMap === tex) return
    puddleMat.envMap = tex
    puddleMat.needsUpdate = true
  }

  setWetness(0)
  return { group, startLightMats, setStartLights, setWetness, setPuddleEnvMap }
}
