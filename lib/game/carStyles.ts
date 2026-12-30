/**
 * Per-model automotive geometry specs.
 *
 * Every car in the roster is built from one of these body archetypes so each machine
 * has its own silhouette, stance, wheel size, lighting signature and aero package
 * instead of sharing a single re-skinned mesh.
 *
 * Station format: [z, halfWidth, top, bottom] — z is metres, +z is the nose.
 */

export type Station = [z: number, halfWidth: number, top: number, bottom: number]

export type CarBodyId =
  | 'coupe'
  | 'muscle'
  | 'supercar'
  | 'jdm'
  | 'gt'
  | 'ev'
  | 'sedan'
  | 'hyper'
  | 'classic'
  | 'prototype'

export type WheelStyleId = 'twin5' | 'mesh' | 'star' | 'aero' | 'classic' | 'split10'
export type WingStyle = 'none' | 'lip' | 'ducktail' | 'gt' | 'swan' | 'engineCover'
export type ExhaustStyle = 'none' | 'dual' | 'quad' | 'center'
export type HeadlightStyle = 'blade' | 'bar' | 'round' | 'quad' | 'cslash'
export type TaillightStyle = 'bar' | 'round' | 'quad' | 'twin'

export interface WheelSpec {
  frontZ: number
  rearZ: number
  track: number
  frontR: number
  rearR: number
  /** Half-width of the tyre in metres. */
  frontW: number
  rearW: number
}

export interface CarBodySpec {
  id: CarBodyId
  label: string
  body: Station[]
  canopy: Station[]
  /** Superellipse exponent of the body cross-section — higher is squarer. */
  n: number
  canopyN: number
  wheel: WheelSpec
  wing: WingStyle
  exhaust: ExhaustStyle
  head: HeadlightStyle
  tail: TaillightStyle
  hoodVents: boolean
  /** Engine-bay louvres on the rear deck (mid/rear engine cars). */
  louvres: boolean
  roofScoop?: boolean
  fin?: boolean
  grille: boolean
  chrome?: boolean
}

export const CAR_BODIES: Record<CarBodyId, CarBodySpec> = {
  coupe: {
    id: 'coupe',
    label: 'Lightweight sports coupe',
    n: 3.6,
    canopyN: 2.9,
    body: [
      [-2.38, 0.7, 0.76, 0.43],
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
    ],
    canopy: [
      [-1.62, 0.64, 0.795, 0.62],
      [-1.42, 0.69, 0.885, 0.62],
      [-1.1, 0.735, 1.05, 0.62],
      [-0.72, 0.75, 1.145, 0.62],
      [-0.32, 0.75, 1.185, 0.62],
      [0.08, 0.74, 1.18, 0.62],
      [0.42, 0.7, 1.105, 0.62],
      [0.72, 0.66, 0.955, 0.62],
      [0.98, 0.6, 0.805, 0.62],
      [1.12, 0.54, 0.735, 0.62],
    ],
    wheel: { frontZ: 1.38, rearZ: -1.38, track: 0.862, frontR: 0.356, rearR: 0.375, frontW: 0.15, rearW: 0.168 },
    wing: 'gt',
    exhaust: 'dual',
    head: 'blade',
    tail: 'bar',
    hoodVents: true,
    louvres: false,
    grille: true,
  },

  muscle: {
    id: 'muscle',
    label: 'Long-hood fastback coupe',
    n: 4.2,
    canopyN: 3.4,
    body: [
      [-2.52, 0.74, 0.82, 0.42],
      [-2.4, 0.92, 0.9, 0.3],
      [-2.05, 1.0, 0.95, 0.22],
      [-1.6, 1.01, 0.96, 0.2],
      [-1.1, 0.96, 0.93, 0.195],
      [-0.5, 0.94, 0.92, 0.19],
      [0.1, 0.95, 0.94, 0.19],
      [0.7, 0.98, 0.97, 0.195],
      [1.2, 1.0, 0.98, 0.2],
      [1.62, 0.99, 0.96, 0.21],
      [2.0, 0.96, 0.92, 0.23],
      [2.3, 0.9, 0.86, 0.26],
      [2.48, 0.78, 0.8, 0.3],
      [2.56, 0.56, 0.74, 0.34],
    ],
    canopy: [
      [-1.52, 0.66, 0.92, 0.72],
      [-1.36, 0.72, 1.06, 0.72],
      [-1.05, 0.76, 1.24, 0.72],
      [-0.65, 0.77, 1.33, 0.72],
      [-0.2, 0.77, 1.335, 0.72],
      [0.2, 0.75, 1.24, 0.72],
      [0.5, 0.72, 1.06, 0.72],
      [0.72, 0.68, 0.92, 0.72],
    ],
    wheel: { frontZ: 1.62, rearZ: -1.55, track: 0.86, frontR: 0.375, rearR: 0.4, frontW: 0.135, rearW: 0.155 },
    wing: 'ducktail',
    exhaust: 'quad',
    head: 'quad',
    tail: 'bar',
    hoodVents: true,
    louvres: false,
    grille: true,
  },

  supercar: {
    id: 'supercar',
    label: 'Mid-engine berlinetta',
    n: 3.15,
    canopyN: 2.7,
    body: [
      [-2.26, 0.78, 0.72, 0.34],
      [-2.14, 0.94, 0.8, 0.24],
      [-1.86, 1.04, 0.86, 0.19],
      [-1.45, 1.06, 0.9, 0.18],
      [-1.0, 0.99, 0.88, 0.175],
      [-0.4, 0.93, 0.84, 0.17],
      [0.2, 0.92, 0.8, 0.165],
      [0.7, 0.95, 0.8, 0.165],
      [1.1, 0.99, 0.815, 0.17],
      [1.5, 0.97, 0.79, 0.18],
      [1.9, 0.9, 0.64, 0.2],
      [2.2, 0.78, 0.51, 0.24],
      [2.34, 0.55, 0.42, 0.3],
    ],
    canopy: [
      [-0.96, 0.62, 0.86, 0.7],
      [-0.82, 0.68, 0.955, 0.7],
      [-0.55, 0.71, 1.06, 0.69],
      [-0.2, 0.72, 1.12, 0.68],
      [0.15, 0.71, 1.11, 0.66],
      [0.45, 0.68, 1.03, 0.64],
      [0.72, 0.64, 0.9, 0.62],
      [0.92, 0.58, 0.77, 0.6],
      [1.02, 0.5, 0.7, 0.58],
    ],
    wheel: { frontZ: 1.32, rearZ: -1.3, track: 0.885, frontR: 0.35, rearR: 0.385, frontW: 0.14, rearW: 0.175 },
    wing: 'gt',
    exhaust: 'center',
    head: 'blade',
    tail: 'round',
    hoodVents: true,
    louvres: true,
    grille: true,
  },

  jdm: {
    id: 'jdm',
    label: 'Compact performance coupe',
    n: 3.9,
    canopyN: 3.0,
    body: [
      [-2.26, 0.7, 0.78, 0.4],
      [-2.16, 0.86, 0.86, 0.27],
      [-1.88, 0.94, 0.9, 0.21],
      [-1.5, 0.95, 0.92, 0.19],
      [-1.0, 0.92, 0.9, 0.185],
      [-0.4, 0.9, 0.88, 0.18],
      [0.2, 0.91, 0.86, 0.18],
      [0.8, 0.94, 0.84, 0.185],
      [1.3, 0.95, 0.8, 0.19],
      [1.75, 0.92, 0.74, 0.2],
      [2.08, 0.84, 0.65, 0.23],
      [2.24, 0.62, 0.56, 0.28],
    ],
    canopy: [
      [-1.44, 0.63, 0.86, 0.68],
      [-1.26, 0.69, 0.98, 0.68],
      [-0.95, 0.73, 1.14, 0.68],
      [-0.55, 0.75, 1.235, 0.68],
      [-0.1, 0.74, 1.25, 0.67],
      [0.25, 0.71, 1.18, 0.65],
      [0.55, 0.67, 1.03, 0.63],
      [0.78, 0.63, 0.88, 0.62],
      [0.95, 0.56, 0.78, 0.6],
    ],
    wheel: { frontZ: 1.3, rearZ: -1.3, track: 0.83, frontR: 0.345, rearR: 0.365, frontW: 0.135, rearW: 0.15 },
    wing: 'swan',
    exhaust: 'dual',
    head: 'bar',
    tail: 'round',
    hoodVents: false,
    louvres: false,
    grille: true,
  },

  gt: {
    id: 'gt',
    label: 'Track-focused GT racer',
    n: 3.45,
    canopyN: 2.9,
    body: [
      [-2.34, 0.8, 0.8, 0.36],
      [-2.2, 0.98, 0.87, 0.24],
      [-1.9, 1.06, 0.9, 0.19],
      [-1.48, 1.08, 0.9, 0.18],
      [-0.95, 1.0, 0.85, 0.175],
      [-0.35, 0.94, 0.8, 0.17],
      [0.25, 0.94, 0.78, 0.17],
      [0.8, 0.98, 0.8, 0.175],
      [1.25, 1.02, 0.8, 0.18],
      [1.65, 0.99, 0.765, 0.19],
      [2.0, 0.9, 0.64, 0.21],
      [2.26, 0.78, 0.53, 0.25],
      [2.38, 0.52, 0.43, 0.3],
    ],
    canopy: [
      [-1.34, 0.64, 0.84, 0.68],
      [-1.18, 0.7, 0.96, 0.68],
      [-0.86, 0.74, 1.12, 0.68],
      [-0.46, 0.76, 1.2, 0.67],
      [-0.05, 0.75, 1.2, 0.66],
      [0.3, 0.72, 1.12, 0.64],
      [0.6, 0.68, 0.99, 0.63],
      [0.84, 0.63, 0.86, 0.61],
      [0.98, 0.55, 0.76, 0.6],
    ],
    wheel: { frontZ: 1.38, rearZ: -1.34, track: 0.9, frontR: 0.355, rearR: 0.38, frontW: 0.15, rearW: 0.175 },
    wing: 'swan',
    exhaust: 'center',
    head: 'cslash',
    tail: 'bar',
    hoodVents: true,
    louvres: true,
    roofScoop: true,
    grille: true,
  },

  ev: {
    id: 'ev',
    label: 'Electric grand tourer',
    n: 3.9,
    canopyN: 3.3,
    body: [
      [-2.5, 0.78, 0.86, 0.4],
      [-2.36, 0.94, 0.92, 0.27],
      [-2.0, 1.0, 0.95, 0.2],
      [-1.52, 1.01, 0.95, 0.185],
      [-0.9, 0.97, 0.92, 0.18],
      [-0.2, 0.96, 0.9, 0.175],
      [0.5, 0.97, 0.87, 0.175],
      [1.1, 0.99, 0.84, 0.18],
      [1.6, 1.0, 0.825, 0.185],
      [2.0, 0.96, 0.73, 0.2],
      [2.3, 0.88, 0.63, 0.23],
      [2.46, 0.62, 0.53, 0.28],
    ],
    canopy: [
      [-1.86, 0.62, 0.88, 0.74],
      [-1.66, 0.7, 1.02, 0.74],
      [-1.3, 0.76, 1.17, 0.73],
      [-0.85, 0.79, 1.27, 0.72],
      [-0.35, 0.8, 1.3, 0.71],
      [0.15, 0.79, 1.26, 0.69],
      [0.55, 0.75, 1.15, 0.66],
      [0.85, 0.7, 1.0, 0.64],
      [1.02, 0.63, 0.87, 0.62],
      [1.1, 0.55, 0.79, 0.6],
    ],
    wheel: { frontZ: 1.52, rearZ: -1.5, track: 0.87, frontR: 0.37, rearR: 0.385, frontW: 0.145, rearW: 0.16 },
    wing: 'lip',
    exhaust: 'none',
    head: 'bar',
    tail: 'bar',
    hoodVents: false,
    louvres: false,
    grille: false,
  },

  sedan: {
    id: 'sedan',
    label: 'High-performance luxury sedan',
    n: 3.75,
    canopyN: 3.2,
    body: [
      [-2.58, 0.74, 0.88, 0.44],
      [-2.44, 0.92, 0.96, 0.3],
      [-2.05, 1.0, 0.99, 0.21],
      [-1.6, 1.01, 1.0, 0.195],
      [-1.0, 0.97, 0.98, 0.19],
      [-0.3, 0.96, 0.96, 0.185],
      [0.4, 0.97, 0.95, 0.185],
      [1.0, 1.0, 0.93, 0.19],
      [1.55, 1.0, 0.9, 0.2],
      [2.0, 0.96, 0.83, 0.22],
      [2.34, 0.88, 0.74, 0.25],
      [2.56, 0.6, 0.62, 0.3],
    ],
    canopy: [
      [-1.74, 0.64, 1.0, 0.76],
      [-1.56, 0.72, 1.13, 0.76],
      [-1.2, 0.77, 1.27, 0.75],
      [-0.75, 0.78, 1.35, 0.74],
      [-0.25, 0.78, 1.36, 0.72],
      [0.2, 0.76, 1.31, 0.7],
      [0.55, 0.72, 1.19, 0.67],
      [0.82, 0.67, 1.04, 0.64],
      [0.98, 0.62, 0.94, 0.63],
      [1.06, 0.55, 0.86, 0.62],
    ],
    wheel: { frontZ: 1.6, rearZ: -1.56, track: 0.87, frontR: 0.365, rearR: 0.375, frontW: 0.14, rearW: 0.15 },
    wing: 'lip',
    exhaust: 'dual',
    head: 'bar',
    tail: 'bar',
    hoodVents: false,
    louvres: false,
    grille: true,
  },

  hyper: {
    id: 'hyper',
    label: 'Low-drag hypercar',
    n: 3.1,
    canopyN: 2.6,
    body: [
      [-2.38, 0.8, 0.72, 0.34],
      [-2.24, 0.99, 0.8, 0.23],
      [-1.95, 1.07, 0.86, 0.185],
      [-1.52, 1.09, 0.9, 0.17],
      [-0.95, 1.0, 0.88, 0.165],
      [-0.3, 0.94, 0.84, 0.16],
      [0.3, 0.94, 0.78, 0.155],
      [0.85, 0.98, 0.785, 0.155],
      [1.3, 1.01, 0.82, 0.165],
      [1.7, 0.97, 0.79, 0.175],
      [2.02, 0.88, 0.62, 0.2],
      [2.26, 0.74, 0.44, 0.24],
      [2.4, 0.5, 0.33, 0.3],
    ],
    canopy: [
      [-0.84, 0.56, 0.86, 0.7],
      [-0.72, 0.64, 0.96, 0.7],
      [-0.46, 0.68, 1.04, 0.69],
      [-0.12, 0.69, 1.08, 0.67],
      [0.2, 0.68, 1.06, 0.65],
      [0.48, 0.64, 0.98, 0.63],
      [0.72, 0.6, 0.86, 0.61],
      [0.9, 0.54, 0.74, 0.59],
      [0.98, 0.46, 0.66, 0.57],
    ],
    wheel: { frontZ: 1.42, rearZ: -1.36, track: 0.9, frontR: 0.355, rearR: 0.4, frontW: 0.15, rearW: 0.185 },
    wing: 'engineCover',
    exhaust: 'center',
    head: 'blade',
    tail: 'bar',
    hoodVents: true,
    louvres: true,
    fin: true,
    grille: true,
  },

  classic: {
    id: 'classic',
    label: '1960s grand tourer',
    n: 2.85,
    canopyN: 2.5,
    body: [
      [-2.3, 0.6, 0.72, 0.4],
      [-2.16, 0.78, 0.78, 0.28],
      [-1.85, 0.88, 0.82, 0.21],
      [-1.45, 0.9, 0.83, 0.19],
      [-0.95, 0.88, 0.82, 0.185],
      [-0.35, 0.87, 0.81, 0.18],
      [0.25, 0.88, 0.8, 0.18],
      [0.85, 0.9, 0.78, 0.185],
      [1.35, 0.9, 0.74, 0.19],
      [1.75, 0.86, 0.68, 0.2],
      [2.08, 0.76, 0.58, 0.23],
      [2.26, 0.5, 0.48, 0.3],
    ],
    canopy: [
      [-1.32, 0.58, 0.82, 0.66],
      [-1.16, 0.64, 0.95, 0.66],
      [-0.86, 0.69, 1.1, 0.66],
      [-0.48, 0.7, 1.19, 0.65],
      [-0.08, 0.7, 1.22, 0.64],
      [0.28, 0.67, 1.16, 0.63],
      [0.58, 0.63, 1.02, 0.61],
      [0.78, 0.58, 0.88, 0.6],
      [0.85, 0.5, 0.8, 0.59],
    ],
    wheel: { frontZ: 1.32, rearZ: -1.28, track: 0.79, frontR: 0.325, rearR: 0.335, frontW: 0.112, rearW: 0.122 },
    wing: 'none',
    exhaust: 'dual',
    head: 'round',
    tail: 'round',
    hoodVents: false,
    louvres: false,
    grille: true,
    chrome: true,
  },

  prototype: {
    id: 'prototype',
    label: 'Endurance prototype',
    n: 3.0,
    canopyN: 2.6,
    body: [
      [-2.48, 0.72, 0.68, 0.32],
      [-2.34, 0.94, 0.78, 0.22],
      [-2.02, 1.05, 0.84, 0.18],
      [-1.55, 1.07, 0.87, 0.17],
      [-0.95, 1.0, 0.84, 0.165],
      [-0.3, 0.94, 0.8, 0.16],
      [0.3, 0.94, 0.77, 0.16],
      [0.85, 0.97, 0.78, 0.165],
      [1.3, 1.01, 0.84, 0.17],
      [1.7, 0.99, 0.8, 0.18],
      [2.05, 0.9, 0.62, 0.2],
      [2.3, 0.74, 0.44, 0.25],
      [2.44, 0.48, 0.34, 0.3],
    ],
    canopy: [
      [-1.02, 0.52, 0.82, 0.68],
      [-0.9, 0.6, 0.93, 0.68],
      [-0.62, 0.64, 1.03, 0.67],
      [-0.24, 0.65, 1.07, 0.65],
      [0.12, 0.64, 1.05, 0.63],
      [0.44, 0.6, 0.96, 0.61],
      [0.7, 0.56, 0.84, 0.59],
      [0.86, 0.5, 0.72, 0.57],
      [0.9, 0.42, 0.66, 0.56],
    ],
    wheel: { frontZ: 1.42, rearZ: -1.38, track: 0.9, frontR: 0.36, rearR: 0.39, frontW: 0.155, rearW: 0.18 },
    wing: 'swan',
    exhaust: 'center',
    head: 'cslash',
    tail: 'bar',
    hoodVents: true,
    louvres: true,
    roofScoop: true,
    fin: true,
    grille: true,
  },
}

export function sampleStation(stations: Station[], z: number): [number, number, number] {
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

/** Body bottom lift over the wheel arches for a given spec and z. */
export function archLift(spec: CarBodySpec, z: number) {
  const { rearZ, frontZ, rearR, frontR } = spec.wheel
  const rear = rearR * 1.46 * Math.exp(-(((z - rearZ) / (rearR * 1.02)) ** 2))
  const front = frontR * 1.46 * Math.exp(-(((z - frontZ) / (frontR * 1.02)) ** 2))
  return rear + front
}

/** Smooth superellipse point around a body section. */
export function superPoint(hw: number, top: number, bottom: number, theta: number, n = 3.6): [number, number] {
  const cy = (top + bottom) / 2
  const ry = (top - bottom) / 2
  const c = Math.cos(theta)
  const s = Math.sin(theta)
  const x = hw * Math.sign(c) * Math.abs(c) ** (2 / n)
  const y = cy + ry * Math.sign(s) * Math.abs(s) ** (2 / n)
  return [x, y]
}
