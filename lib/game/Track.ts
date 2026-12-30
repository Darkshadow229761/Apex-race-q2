import * as THREE from 'three'
import {
  KERB_WIDTH,
  ROAD_HALF,
  TRACK_CONTROL_POINTS,
  WORLD_SCALE,
  clamp,
  lerp,
  mod,
  smoothstep,
} from './config'

export interface TrackProjection {
  index: number
  fi: number
  s: number
  lateral: number
  y: number
  fwdX: number
  fwdZ: number
  rx: number
  rz: number
  curvature: number
}

export interface TrackPoint {
  x: number
  y: number
  z: number
  fwdX: number
  fwdZ: number
  rx: number
  rz: number
  curvature: number
}

function smoothArray(src: number[], radius: number, passes = 1) {
  let cur = src
  const n = src.length
  for (let p = 0; p < passes; p++) {
    const next = new Array<number>(n)
    let sum = 0
    for (let k = -radius; k <= radius; k++) sum += cur[mod(k, n)]
    const w = radius * 2 + 1
    for (let i = 0; i < n; i++) {
      next[i] = sum / w
      sum += cur[mod(i + radius + 1, n)] - cur[mod(i - radius, n)]
    }
    cur = next
  }
  return cur
}

function dilateBools(src: boolean[], radius: number) {
  const n = src.length
  const out = new Array<boolean>(n).fill(false)
  for (let i = 0; i < n; i++) {
    if (!src[i]) continue
    for (let k = -radius; k <= radius; k++) out[mod(i + k, n)] = true
  }
  return out
}

export class Track {
  readonly N: number
  readonly points: THREE.Vector3[] = []
  readonly fwdX: Float32Array
  readonly fwdZ: Float32Array
  readonly rx: Float32Array
  readonly rz: Float32Array
  readonly curvature: Float32Array
  readonly racingLine: Float32Array
  readonly kerbLeft: Uint8Array
  readonly kerbRight: Uint8Array
  readonly runoffLeft: Float32Array
  readonly runoffRight: Float32Array
  readonly gravelLeft: Uint8Array
  readonly gravelRight: Uint8Array
  readonly limitLeft: Float32Array
  readonly limitRight: Float32Array
  readonly wallLeft: Float32Array
  readonly wallRight: Float32Array
  readonly dists: Float32Array
  readonly spacing: number
  readonly length: number
  readonly curve: THREE.CatmullRomCurve3
  readonly bounds = { minX: 0, maxX: 0, minZ: 0, maxZ: 0, centerX: 0, centerZ: 0 }
  readonly mapPoints: [number, number][]
  readonly cornerCount: number
  /** 0..1 wetness set by the atmosphere. Dampens surface grip without making the car undriveable. */
  wetness = 0

  /**
   * Route control points are authored as [x, z, elevation] (metres, before scaling).
   * The world is Y-up, so the elevation becomes Y and the second value becomes Z.
   */
  constructor(controlPoints: [number, number, number][] = TRACK_CONTROL_POINTS, worldScale = WORLD_SCALE) {
    const pts = controlPoints.map(([x, z, elevation]) => new THREE.Vector3(x * worldScale, elevation, z * worldScale))
    this.curve = new THREE.CatmullRomCurve3(pts, true, 'centripetal', 0.5)
    this.curve.arcLengthDivisions = 5000
    this.length = this.curve.getLength()
    this.N = 900
    this.spacing = this.length / this.N

    const spaced = this.curve.getSpacedPoints(this.N)
    for (let i = 0; i < this.N; i++) this.points.push(spaced[i].clone())

    this.fwdX = new Float32Array(this.N)
    this.fwdZ = new Float32Array(this.N)
    this.rx = new Float32Array(this.N)
    this.rz = new Float32Array(this.N)
    this.curvature = new Float32Array(this.N)
    this.racingLine = new Float32Array(this.N)
    this.kerbLeft = new Uint8Array(this.N)
    this.kerbRight = new Uint8Array(this.N)
    this.runoffLeft = new Float32Array(this.N)
    this.runoffRight = new Float32Array(this.N)
    this.gravelLeft = new Uint8Array(this.N)
    this.gravelRight = new Uint8Array(this.N)
    this.limitLeft = new Float32Array(this.N)
    this.limitRight = new Float32Array(this.N)
    this.wallLeft = new Float32Array(this.N)
    this.wallRight = new Float32Array(this.N)
    this.dists = new Float32Array(this.N)

    // cumulative arc length
    let acc = 0
    for (let i = 0; i < this.N; i++) {
      this.dists[i] = acc
      const a = this.points[i]
      const b = this.points[(i + 1) % this.N]
      acc += Math.hypot(b.x - a.x, b.z - a.z)
    }
    this.length = acc
    this.spacing = acc / this.N

    // bounds
    let minX = Infinity
    let maxX = -Infinity
    let minZ = Infinity
    let maxZ = -Infinity
    for (const p of this.points) {
      minX = Math.min(minX, p.x)
      maxX = Math.max(maxX, p.x)
      minZ = Math.min(minZ, p.z)
      maxZ = Math.max(maxZ, p.z)
    }
    this.bounds.minX = minX
    this.bounds.maxX = maxX
    this.bounds.minZ = minZ
    this.bounds.maxZ = maxZ
    this.bounds.centerX = (minX + maxX) / 2
    this.bounds.centerZ = (minZ + maxZ) / 2

    // horizontal frames
    for (let i = 0; i < this.N; i++) {
      const prev = this.points[mod(i - 1, this.N)]
      const next = this.points[(i + 1) % this.N]
      const dx = next.x - prev.x
      const dz = next.z - prev.z
      const l = Math.hypot(dx, dz) || 1
      const fx = dx / l
      const fz = dz / l
      this.fwdX[i] = fx
      this.fwdZ[i] = fz
      // right-hand side of travel direction in the x/z plane
      this.rx[i] = fz
      this.rz[i] = -fx
    }

    // signed curvature (positive = right-hand turn)
    const rawK = new Array<number>(this.N).fill(0)
    for (let i = 0; i < this.N; i++) {
      const a = mod(i - 1, this.N)
      const b = mod(i + 1, this.N)
      const yawA = Math.atan2(this.fwdX[a], this.fwdZ[a])
      const yawB = Math.atan2(this.fwdX[b], this.fwdZ[b])
      let d = yawB - yawA
      while (d > Math.PI) d -= Math.PI * 2
      while (d < -Math.PI) d += Math.PI * 2
      rawK[i] = d / (2 * this.spacing)
    }
    const kSmooth = smoothArray(rawK, 7, 2)
    const kVerySmooth = smoothArray(rawK, 16, 1)

    // kerbs, run-off and barriers
    const cornerRaw = kSmooth.map((k) => Math.abs(k) > 0.0085)
    const cornerMask = dilateBools(cornerRaw, 10)
    const gravelRawL: boolean[] = []
    const gravelRawR: boolean[] = []
    const runL = new Array<number>(this.N).fill(0)
    const runR = new Array<number>(this.N).fill(0)
    const wl = new Array<number>(this.N).fill(0)
    const wr = new Array<number>(this.N).fill(0)
    const ll = new Array<number>(this.N).fill(0)
    const lr = new Array<number>(this.N).fill(0)
    const lineRaw = new Array<number>(this.N).fill(0)

    for (let i = 0; i < this.N; i++) {
      const k = kSmooth[i]
      const ak = Math.abs(k)
      this.curvature[i] = k
      const isCorner = cornerMask[i]
      this.kerbLeft[i] = isCorner ? 1 : 0
      this.kerbRight[i] = isCorner ? 1 : 0
      const extra = clamp((ak - 0.006) * 300, 0, 6.5)
      const positive = k > 0 // right turn: outside is left
      const outsideL = positive
      const outsideR = !positive

      let rl = 1.3
      let rr = 1.3
      let gl = false
      let gr = false

      if (isCorner) {
        if (outsideL) {
          rl = 2.2 + extra
          gl = true
        } else {
          rl = 0.7 + extra * 0.3
        }
        if (outsideR) {
          rr = 2.2 + extra
          gr = true
        } else {
          rr = 0.7 + extra * 0.3
        }
      }
      runL[i] = rl
      runR[i] = rr
      gravelRawL.push(gl)
      gravelRawR.push(gr)
      this.gravelLeft[i] = gl ? 1 : 0
      this.gravelRight[i] = gr ? 1 : 0

      const wLo = ROAD_HALF + KERB_WIDTH + rl + 1.9
      const wRo = ROAD_HALF + KERB_WIDTH + rr + 1.9
      wl[i] = wLo
      wr[i] = wRo
      this.wallLeft[i] = wLo
      this.wallRight[i] = wRo
      ll[i] = wLo - 1.05
      lr[i] = wRo - 1.05

      // inside of the corner for the reference racing line, scaled with the wider asphalt
      const lineScale = ROAD_HALF / 8.0
      lineRaw[i] = clamp(kVerySmooth[i] * 225 * lineScale, -3.35 * lineScale, 3.35 * lineScale)
    }

    const lineSmooth = smoothArray(lineRaw, 10, 2)
    for (let i = 0; i < this.N; i++) {
      this.runoffLeft[i] = runL[i]
      this.runoffRight[i] = runR[i]
      this.limitLeft[i] = ll[i]
      this.limitRight[i] = lr[i]
      this.racingLine[i] = clamp(lineSmooth[i], -3.3 * (ROAD_HALF / 8.0), 3.3 * (ROAD_HALF / 8.0))
    }

    // Count distinct corners for UI copy
    let corners = 0
    let inCorner = false
    for (let i = 0; i < this.N; i++) {
      const c = Math.abs(kSmooth[i]) > 0.012
      if (c && !inCorner) corners++
      if (!c) {
        // small hysteresis gap before allowing another corner
        let gap = 0
        for (let k = 1; k < 14; k++) if (Math.abs(kSmooth[mod(i + k, this.N)]) > 0.012) gap = k
        if (gap === 0) inCorner = false
      } else {
        inCorner = true
      }
    }
    this.cornerCount = Math.max(1, corners)

    // normalised minimap outline
    const pad = 6
    const spanX = Math.max(1, maxX - minX)
    const spanZ = Math.max(1, maxZ - minZ)
    const w = 100 - pad * 2
    const h = 100 - pad * 2
    const scale = Math.min(w / spanX, h / spanZ)
    const ox = pad + (w - spanX * scale) / 2
    const oy = pad + (h - spanZ * scale) / 2
    const mp: [number, number][] = []
    for (let i = 0; i < this.N; i += 6) {
      const p = this.points[i]
      mp.push([ox + (p.x - minX) * scale, 100 - (oy + (p.z - minZ) * scale)])
    }
    this.mapPoints = mp
  }

  wrapS(s: number) {
    return mod(s, this.length)
  }

  /** Interpolated track frame at an arc-length position, optionally offset laterally (metres, +right). */
  pointAt(s: number, lateral = 0): TrackPoint {
    const ss = this.wrapS(s)
    const f = ss / this.spacing
    const i0 = Math.floor(f) % this.N
    const i1 = (i0 + 1) % this.N
    const t = f - Math.floor(f)
    const a = this.points[i0]
    const b = this.points[i1]
    const fx = lerp(this.fwdX[i0], this.fwdX[i1], t)
    const fz = lerp(this.fwdZ[i0], this.fwdZ[i1], t)
    const l = Math.hypot(fx, fz) || 1
    const rx = fz / l
    const rz = -fx / l
    return {
      x: lerp(a.x, b.x, t) + rx * lateral,
      y: lerp(a.y, b.y, t),
      z: lerp(a.z, b.z, t) + rz * lateral,
      fwdX: fx / l,
      fwdZ: fz / l,
      rx,
      rz,
      curvature: lerp(this.curvature[i0], this.curvature[i1], t),
    }
  }

  /** World position offset laterally from the centreline. */
  posAt(s: number, lateral = 0, target = new THREE.Vector3()) {
    const p = this.pointAt(s, lateral)
    return target.set(p.x, p.y, p.z)
  }

  heightAt(s: number) {
    return this.pointAt(s).y
  }

  private arrAt(arr: Float32Array | Uint8Array, fi: number) {
    const i0 = Math.floor(fi) % this.N
    const i1 = (i0 + 1) % this.N
    const t = fi - Math.floor(fi)
    return lerp(arr[i0], arr[i1], t)
  }

  /** Project a world x/z position onto the circuit, searching near a hint index. */
  nearest(x: number, z: number, hint = -1, out?: TrackProjection): TrackProjection {
    const N = this.N
    let h = hint
    if (h < 0 || h >= N) {
      let best = 0
      let bd = Infinity
      for (let i = 0; i < N; i += 2) {
        const p = this.points[i]
        const d = (p.x - x) ** 2 + (p.z - z) ** 2
        if (d < bd) {
          bd = d
          best = i
        }
      }
      h = best
    } else {
      const p = this.points[h]
      if ((p.x - x) ** 2 + (p.z - z) ** 2 > 90 * 90) {
        let best = h
        let bd = Infinity
        for (let i = 0; i < N; i += 2) {
          const q = this.points[i]
          const d = (q.x - x) ** 2 + (q.z - z) ** 2
          if (d < bd) {
            bd = d
            best = i
          }
        }
        h = best
      }
    }

    let bestIdx = h
    let bd = Infinity
    for (let k = -26; k <= 26; k++) {
      const i = mod(h + k, N)
      const p = this.points[i]
      const d = (p.x - x) ** 2 + (p.z - z) ** 2
      if (d < bd) {
        bd = d
        bestIdx = i
      }
    }

    // project on the two adjacent segments and take the closer one
    let bestT = 0
    let bestSeg = bestIdx
    let bestD = Infinity
    for (const seg of [mod(bestIdx - 1, N), bestIdx]) {
      const a = this.points[seg]
      const b = this.points[(seg + 1) % N]
      const abx = b.x - a.x
      const abz = b.z - a.z
      const len2 = abx * abx + abz * abz || 1
      const t = clamp(((x - a.x) * abx + (z - a.z) * abz) / len2, 0, 1)
      const px = a.x + abx * t
      const pz = a.z + abz * t
      const d = (px - x) ** 2 + (pz - z) ** 2
      if (d < bestD) {
        bestD = d
        bestT = t
        bestSeg = seg
      }
    }

    const segLen = this.dists[(bestSeg + 1) % N] > this.dists[bestSeg]
      ? this.dists[(bestSeg + 1) % N] - this.dists[bestSeg]
      : this.length - this.dists[bestSeg]
    const s = mod(this.dists[bestSeg] + segLen * bestT, this.length)
    const p0 = this.points[bestSeg]
    const p1 = this.points[(bestSeg + 1) % N]
    const px = lerp(p0.x, p1.x, bestT)
    const pz = lerp(p0.z, p1.z, bestT)
    const fi = (bestSeg + bestT) % N
    const rx = this.arrAt(this.rx, fi)
    const rz = this.arrAt(this.rz, fi)
    const rl = Math.hypot(rx, rz) || 1
    const lat = (x - px) * (rx / rl) + (z - pz) * (rz / rl)
    const res = out ?? ({} as TrackProjection)
    res.index = bestIdx
    res.fi = fi
    res.s = s
    res.lateral = lat
    res.y = lerp(p0.y, p1.y, bestT)
    const fx = this.arrAt(this.fwdX, fi)
    const fz = this.arrAt(this.fwdZ, fi)
    const fl = Math.hypot(fx, fz) || 1
    res.fwdX = fx / fl
    res.fwdZ = fz / fl
    res.rx = res.fwdZ
    res.rz = -res.fwdX
    res.curvature = this.arrAt(this.curvature, fi)
    return res
  }

  /** Signed distance to the centreline — helper for terrain flattening and object placement. */
  distanceToCenter(x: number, z: number, stride = 6) {
    let bd = Infinity
    let bi = 0
    for (let i = 0; i < this.N; i += stride) {
      const p = this.points[i]
      const d = (p.x - x) ** 2 + (p.z - z) ** 2
      if (d < bd) {
        bd = d
        bi = i
      }
    }
    // refine around the closest coarse sample
    for (let k = -stride; k <= stride; k++) {
      const p = this.points[mod(bi + k, this.N)]
      const d = (p.x - x) ** 2 + (p.z - z) ** 2
      if (d < bd) {
        bd = d
        bi = mod(bi + k, this.N)
      }
    }
    return { dist: Math.sqrt(bd), index: bi, y: this.points[bi].y }
  }

  gridSlot(slot: number) {
    const row = Math.floor(slot / 2)
    const col = slot % 2
    const back = 7.5 + row * 7.2 + (col === 1 ? 2.3 : 0)
    const s = this.length - back
    const lateral = col === 0 ? -ROAD_HALF * 0.33 : ROAD_HALF * 0.33
    const pt = this.pointAt(s)
    return {
      s,
      lateral,
      x: pt.x + pt.rx * lateral,
      y: pt.y,
      z: pt.z + pt.rz * lateral,
      yaw: Math.atan2(pt.fwdX, pt.fwdZ),
      fwdX: pt.fwdX,
      fwdZ: pt.fwdZ,
    }
  }

  /** Race-style aid: amount of kerb / run-off at a lateral offset. */
  surfaceAt(s: number, lateral: number) {
    const fi = this.wrapS(s) / this.spacing
    const kerb = lateral > 0
      ? this.arrAt(this.kerbRight, fi) > 0.5
      : this.arrAt(this.kerbLeft, fi) > 0.5
    const side = lateral > 0
    const runoff = side ? this.arrAt(this.runoffRight, fi) : this.arrAt(this.runoffLeft, fi)
    const gravel = (side ? this.gravelRight[Math.floor(fi) % this.N] : this.gravelLeft[Math.floor(fi) % this.N]) === 1
    const abs = Math.abs(lateral)
    const wet = this.wetness
    if (abs <= ROAD_HALF - 0.15) return { grip: 1 - 0.13 * wet, rough: 0.05 * wet, type: 'tarmac' as const }
    if (kerb && abs <= ROAD_HALF + KERB_WIDTH) return { grip: 0.93 - 0.1 * wet, rough: 0.55, type: 'kerb' as const }
    if (abs <= ROAD_HALF + (kerb ? KERB_WIDTH : 0.15) + 0.25) {
      return { grip: 0.82 - 0.09 * wet, rough: 0.35, type: 'edge' as const }
    }
    if (gravel && abs <= ROAD_HALF + KERB_WIDTH + runoff) {
      return { grip: 0.5 - 0.14 * wet, rough: 1, type: 'gravel' as const }
    }
    return { grip: 0.46 - 0.14 * wet, rough: 1, type: 'grass' as const }
  }

  limitAt(s: number, lateral: number) {
    const fi = this.wrapS(s) / this.spacing
    return lateral > 0 ? this.arrAt(this.limitRight, fi) : this.arrAt(this.limitLeft, fi)
  }

  cornerNameAt(s: number) {
    const frac = mod(s, this.length) / this.length
    return frac
  }
}

/** Curvature profile used by AI for speed planning. */
export function buildSpeedProfile(track: Track, lateralGrip: number, brakeAccel: number) {
  const N = track.N
  const vMax = new Array<number>(N).fill(95)
  const grip = lateralGrip * 9.81
  for (let i = 0; i < N; i++) {
    const k = Math.abs(track.curvature[i]) + 0.00035
    vMax[i] = Math.min(95, Math.sqrt(grip / k))
  }
  // backward pass for braking, forward pass for acceleration limits
  const ds = track.spacing
  for (let pass = 0; pass < 2; pass++) {
    for (let i = N - 1; i >= 0; i--) {
      const next = vMax[(i + 1) % N]
      const limit = Math.sqrt(next * next + 2 * brakeAccel * ds)
      if (vMax[i] > limit) vMax[i] = limit
    }
  }
  return vMax
}
