import * as THREE from 'three'
import { makeRng } from './config'

type Ctx = CanvasRenderingContext2D

function hash2(x: number, y: number, seed: number) {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 144665)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  h ^= h >>> 16
  return (h >>> 0) / 4294967295
}

function smooth(t: number) {
  return t * t * (3 - 2 * t)
}

/** Tileable value noise. `period` is the lattice period. */
function vnoise(x: number, y: number, period: number, seed: number) {
  const xi = Math.floor(x)
  const yi = Math.floor(y)
  const xf = smooth(x - xi)
  const yf = smooth(y - yi)
  const w = (n: number) => ((n % period) + period) % period
  const a = hash2(w(xi), w(yi), seed)
  const b = hash2(w(xi + 1), w(yi), seed)
  const c = hash2(w(xi), w(yi + 1), seed)
  const d = hash2(w(xi + 1), w(yi + 1), seed)
  return a + (b - a) * xf + (c - a) * yf + (a - b - c + d) * xf * yf
}

function fbm(u: number, v: number, period: number, seed: number, octaves = 4) {
  let amp = 0.5
  let sum = 0
  let norm = 0
  let p = period
  for (let o = 0; o < octaves; o++) {
    sum += amp * vnoise(u * p, v * p, p, seed + o * 17)
    norm += amp
    amp *= 0.5
    p *= 2
  }
  return sum / norm
}

function makeCanvas(w: number, h: number) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return c
}

function canvasTexture(
  canvas: HTMLCanvasElement,
  opts: { srgb?: boolean; repeat?: [number, number]; anisotropy?: number } = {},
) {
  const tex = new THREE.CanvasTexture(canvas)
  if (opts.srgb !== false) tex.colorSpace = THREE.SRGBColorSpace
  if (opts.repeat) {
    tex.wrapS = THREE.RepeatWrapping
    tex.wrapT = THREE.RepeatWrapping
    tex.repeat.set(opts.repeat[0], opts.repeat[1])
  }
  tex.anisotropy = opts.anisotropy ?? 8
  tex.needsUpdate = true
  return tex
}

/* ------------------------------------------------------------------ */
/* Asphalt                                                             */
/* ------------------------------------------------------------------ */

export function makeAsphaltTextures(anisotropy = 8) {
  const S = 1024
  const albedo = makeCanvas(S, S)
  const ctx = albedo.getContext('2d')!
  const img = ctx.createImageData(S, S)
  const d = img.data
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const u = x / S
      const v = y / S
      const macro = fbm(u, v, 4, 11, 4)
      const mid = fbm(u, v, 22, 31, 3)
      const grain = hash2(x, y, 7)
      let val = 57 + (macro - 0.5) * 16 + (mid - 0.5) * 10 + (grain - 0.5) * 14
      const i = (y * S + x) * 4
      d[i] = val * 1.02
      d[i + 1] = val * 1.01
      d[i + 2] = val * 1.05
      d[i + 3] = 255
    }
  }
  ctx.putImageData(img, 0, 0)
  const rng = makeRng(9001)

  // exposed aggregate — thousands of tiny mineral chips
  for (let i = 0; i < 11000; i++) {
    const x = rng() * S
    const y = rng() * S
    const r = 0.3 + rng() * 1.1
    const light = rng()
    const a = 0.04 + rng() * 0.13
    ctx.fillStyle =
      light > 0.66
        ? `rgba(150,148,144,${a})`
        : light > 0.32
          ? `rgba(84,85,86,${a * 1.25})`
          : `rgba(18,18,20,${a * 1.5})`
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
  }

  // darker bitumen-rich patches
  for (let i = 0; i < 10; i++) {
    const x = rng() * S
    const y = rng() * S
    const rx = 60 + rng() * 170
    const ry = 30 + rng() * 100
    const rot = rng() * Math.PI
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1)
    g.addColorStop(0, 'rgba(14,15,17,0.2)')
    g.addColorStop(0.7, 'rgba(16,17,19,0.11)')
    g.addColorStop(1, 'rgba(16,17,19,0)')
    for (let ox = -1; ox <= 1; ox++) {
      for (let oy = -1; oy <= 1; oy++) {
        ctx.save()
        ctx.translate(x + ox * S, y + oy * S)
        ctx.rotate(rot)
        ctx.scale(rx, ry)
        ctx.fillStyle = g
        ctx.beginPath()
        ctx.arc(0, 0, 1, 0, Math.PI * 2)
        ctx.fill()
        ctx.restore()
      }
    }
  }

  // hairline cracks and sealed seams
  for (let i = 0; i < 20; i++) {
    let x = rng() * S
    let y = rng() * S
    let ang = rng() * Math.PI * 2
    ctx.strokeStyle = `rgba(10,10,12,${0.2 + rng() * 0.25})`
    ctx.lineWidth = 0.7 + rng() * 1.1
    ctx.beginPath()
    ctx.moveTo(x, y)
    const segs = 5 + Math.floor(rng() * 9)
    for (let s = 0; s < segs; s++) {
      ang += (rng() - 0.5) * 0.9
      x += Math.cos(ang) * (14 + rng() * 28)
      y += Math.sin(ang) * (14 + rng() * 28)
      ctx.lineTo(x, y)
    }
    ctx.stroke()
  }

  // faint rubber dusting
  for (let i = 0; i < 26; i++) {
    ctx.fillStyle = `rgba(8,8,9,${0.025 + rng() * 0.035})`
    ctx.beginPath()
    ctx.ellipse(rng() * S, rng() * S, 60 + rng() * 150, 12 + rng() * 36, rng() * Math.PI, 0, Math.PI * 2)
    ctx.fill()
  }

  const map = canvasTexture(albedo, { srgb: true, repeat: [1, 1], anisotropy })

  // roughness map (green channel used)
  const R = 256
  const rough = makeCanvas(R, R)
  const rctx = rough.getContext('2d')!
  const rimg = rctx.createImageData(R, R)
  for (let y = 0; y < R; y++) {
    for (let x = 0; x < R; x++) {
      const u = x / R
      const v = y / R
      const n = fbm(u, v, 10, 51, 4)
      const streak = fbm(u * 0.35, v * 3.2, 8, 91, 2)
      const val = Math.round(255 * (0.84 + (n - 0.5) * 0.12 + (streak - 0.5) * 0.1))
      const i = (y * R + x) * 4
      rimg.data[i] = val
      rimg.data[i + 1] = val
      rimg.data[i + 2] = val
      rimg.data[i + 3] = 255
    }
  }
  rctx.putImageData(rimg, 0, 0)
  const roughnessMap = canvasTexture(rough, { srgb: false, repeat: [1, 1] })

  // normal map derived from tileable micro-height
  const N = 256
  const nCanvas = makeCanvas(N, N)
  const nctx = nCanvas.getContext('2d')!
  const nimg = nctx.createImageData(N, N)
  const height = (u: number, v: number) => fbm(u, v, 26, 71, 4) * 0.65 + fbm(u, v, 9, 13, 3) * 0.35
  const eps = 1 / N
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const u = x / N
      const v = y / N
      const dx = (height(u + eps, v) - height(u - eps, v)) * 26
      const dy = (height(u, v + eps) - height(u, v - eps)) * 26
      const nx = -dx
      const ny = -dy
      const nz = 1
      const l = Math.hypot(nx, ny, nz)
      const i = (y * N + x) * 4
      nimg.data[i] = Math.round(((nx / l) * 0.5 + 0.5) * 255)
      nimg.data[i + 1] = Math.round(((ny / l) * 0.5 + 0.5) * 255)
      nimg.data[i + 2] = Math.round(((nz / l) * 0.5 + 0.5) * 255)
      nimg.data[i + 3] = 255
    }
  }
  nctx.putImageData(nimg, 0, 0)
  const normalMap = canvasTexture(nCanvas, { srgb: false, repeat: [1, 1], anisotropy })

  return { map, roughnessMap, normalMap }
}

/* ------------------------------------------------------------------ */
/* Ground textures                                                     */
/* ------------------------------------------------------------------ */

export function makeGrassTexture(anisotropy = 4) {
  const S = 512
  const c = makeCanvas(S, S)
  const ctx = c.getContext('2d')!
  const img = ctx.createImageData(S, S)
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const u = x / S
      const v = y / S
      const n = fbm(u, v, 8, 201, 4)
      const blade = hash2(x, y, 9)
      const val = 198 + (n - 0.5) * 82 + (blade - 0.5) * 48
      const i = (y * S + x) * 4
      img.data[i] = val * 0.96
      img.data[i + 1] = val * 1.0
      img.data[i + 2] = val * 0.86
      img.data[i + 3] = 255
    }
  }
  ctx.putImageData(img, 0, 0)
  const rng = makeRng(302)
  for (let i = 0; i < 9000; i++) {
    const x = rng() * S
    const y = rng() * S
    const l = 2 + rng() * 6
    ctx.strokeStyle = rng() > 0.5 ? `rgba(210,214,170,${0.05 + rng() * 0.12})` : `rgba(36,44,24,${0.06 + rng() * 0.14})`
    ctx.lineWidth = 0.6 + rng() * 0.8
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(x + (rng() - 0.5) * 2.5, y - l)
    ctx.stroke()
  }
  return canvasTexture(c, { srgb: true, repeat: [1, 1], anisotropy })
}

export function makeGravelTexture(anisotropy = 8) {
  const S = 512
  const c = makeCanvas(S, S)
  const ctx = c.getContext('2d')!
  const img = ctx.createImageData(S, S)
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const n = fbm(x / S, y / S, 10, 501, 3)
      const g = hash2(x, y, 17)
      const v = 128 + (n - 0.5) * 50 + (g - 0.5) * 44
      const i = (y * S + x) * 4
      img.data[i] = v * 1.02
      img.data[i + 1] = v * 0.92
      img.data[i + 2] = v * 0.76
      img.data[i + 3] = 255
    }
  }
  ctx.putImageData(img, 0, 0)
  const rng = makeRng(7123)
  for (let i = 0; i < 5200; i++) {
    const x = rng() * S
    const y = rng() * S
    const r = 0.7 + rng() * 2.4
    const bright = rng()
    ctx.fillStyle =
      bright > 0.55
        ? `rgba(206,194,170,${0.22 + rng() * 0.35})`
        : bright > 0.22
          ? `rgba(122,108,86,${0.25 + rng() * 0.3})`
          : `rgba(58,50,40,${0.25 + rng() * 0.35})`
    ctx.beginPath()
    ctx.ellipse(x, y, r, r * (0.6 + rng() * 0.5), rng() * Math.PI, 0, Math.PI * 2)
    ctx.fill()
  }
  return canvasTexture(c, { srgb: true, repeat: [1, 1], anisotropy })
}

export function makeConcreteTexture(anisotropy = 4) {
  const S = 256
  const c = makeCanvas(S, S)
  const ctx = c.getContext('2d')!
  const img = ctx.createImageData(S, S)
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const n = fbm(x / S, y / S, 5, 811, 3)
      const g = hash2(x, y, 3)
      const v = 176 + (n - 0.5) * 34 + (g - 0.5) * 14
      const i = (y * S + x) * 4
      img.data[i] = v
      img.data[i + 1] = v * 0.985
      img.data[i + 2] = v * 0.95
      img.data[i + 3] = 255
    }
  }
  ctx.putImageData(img, 0, 0)
  const rng = makeRng(44)
  for (let i = 0; i < 13; i++) {
    const x = rng() * S
    const g = ctx.createLinearGradient(x, 0, x + 8, S)
    g.addColorStop(0, 'rgba(60,56,50,0.0)')
    g.addColorStop(0.3, `rgba(60,56,50,${0.04 + rng() * 0.07})`)
    g.addColorStop(1, 'rgba(60,56,50,0.0)')
    ctx.fillStyle = g
    ctx.fillRect(x, 0, 3 + rng() * 14, S)
  }
  return canvasTexture(c, { srgb: true, repeat: [1, 1], anisotropy })
}

export function makeCarbonTexture() {
  const S = 64
  const c = makeCanvas(S, S)
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#111214'
  ctx.fillRect(0, 0, S, S)
  for (let y = 0; y < S; y += 8) {
    for (let x = 0; x < S; x += 8) {
      const odd = ((x + y) / 8) % 2 === 0
      const g = ctx.createLinearGradient(x, y, x + 8, y + 8)
      g.addColorStop(0, odd ? '#2b2d31' : '#121316')
      g.addColorStop(0.5, odd ? '#17181b' : '#25272b')
      g.addColorStop(1, odd ? '#2c2e32' : '#111214')
      ctx.fillStyle = g
      ctx.fillRect(x, y, 8, 8)
    }
  }
  const tex = canvasTexture(c, { srgb: true, repeat: [1, 1] })
  tex.magFilter = THREE.LinearFilter
  return tex
}

export function makeWaterNormalTexture() {
  const S = 256
  const c = makeCanvas(S, S)
  const ctx = c.getContext('2d')!
  const img = ctx.createImageData(S, S)
  const h = (u: number, v: number) => fbm(u, v, 8, 1301, 4) * 0.7 + fbm(u, v, 20, 1337, 2) * 0.3
  const eps = 1 / S
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const u = x / S
      const v = y / S
      const dx = (h(u + eps, v) - h(u - eps, v)) * 16
      const dy = (h(u, v + eps) - h(u, v - eps)) * 16
      const nx = -dx
      const ny = -dy
      const nz = 1
      const l = Math.hypot(nx, ny, nz)
      const i = (y * S + x) * 4
      img.data[i] = ((nx / l) * 0.5 + 0.5) * 255
      img.data[i + 1] = ((ny / l) * 0.5 + 0.5) * 255
      img.data[i + 2] = ((nz / l) * 0.5 + 0.5) * 255
      img.data[i + 3] = 255
    }
  }
  ctx.putImageData(img, 0, 0)
  const tex = canvasTexture(c, { srgb: false, repeat: [26, 26] })
  return tex
}

/* ------------------------------------------------------------------ */
/* Signage / decals                                                    */
/* ------------------------------------------------------------------ */

export function makeCheckerTexture(cols = 12, rows = 3) {
  const c = makeCanvas(512, 128)
  const ctx = c.getContext('2d')!
  const cw = 512 / cols
  const ch = 128 / rows
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      ctx.fillStyle = (x + y) % 2 === 0 ? '#f2efe8' : '#0d0e10'
      ctx.fillRect(x * cw, y * ch, cw + 1, ch + 1)
    }
  }
  return canvasTexture(c, { srgb: true })
}

export function makeCrowdTexture() {
  const W = 1024
  const H = 256
  const c = makeCanvas(W, H)
  const ctx = c.getContext('2d')!
  const rng = makeRng(88)
  ctx.fillStyle = '#1a1c1f'
  ctx.fillRect(0, 0, W, H)
  const palette = ['#e7e1d4', '#b5402b', '#d99a32', '#2b5e8c', '#3b3f45', '#788671', '#f0ede6', '#8a3d57', '#c66b3d', '#2a2c30']
  const cols = 168
  const rows = 11
  const cw = W / cols
  const rh = H / rows
  for (let r = 0; r < rows; r++) {
    // stair shadow bands
    ctx.fillStyle = 'rgba(0,0,0,0.28)'
    ctx.fillRect(0, r * rh + rh * 0.82, W, rh * 0.18)
    for (let i = 0; i < cols; i++) {
      if (rng() < 0.1) continue
      const x = i * cw + cw * 0.5 + (rng() - 0.5) * cw * 0.3
      const y = r * rh + rh * 0.5 + (rng() - 0.5) * rh * 0.15
      const scale = 0.85 + rng() * 0.3
      ctx.fillStyle = palette[Math.floor(rng() * palette.length)]
      ctx.fillRect(x - cw * 0.34 * scale, y - rh * 0.16, cw * 0.68 * scale, rh * 0.5)
      ctx.fillStyle = rng() > 0.45 ? '#d6a47c' : '#a97852'
      ctx.beginPath()
      ctx.arc(x, y - rh * 0.27, cw * 0.24, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  return canvasTexture(c, { srgb: true, anisotropy: 4 })
}

export interface BoardVariant {
  bg: string
  fg: string
  accent: string
  text: string
  sub?: string
  style: 'solid' | 'split' | 'outline'
}

export const BOARD_VARIANTS: BoardVariant[] = [
  { bg: '#0d0f11', fg: '#f2efe8', accent: '#ff4a1c', text: 'APEX//RACING', sub: 'VALE CIRCUIT', style: 'solid' },
  { bg: '#ff4a1c', fg: '#0c0d0f', accent: '#0c0d0f', text: 'VELOCE', sub: 'CORSE · ITALIA', style: 'split' },
  { bg: '#101214', fg: '#f2efe8', accent: '#e7bd3f', text: 'KESTREL GP', sub: 'PRECISION ENGINEERING', style: 'outline' },
  { bg: '#e8e4db', fg: '#131517', accent: '#ff4a1c', text: 'NORDLICHT', sub: 'PERFORMANCE SYSTEMS', style: 'split' },
  { bg: '#121417', fg: '#ff6a2a', accent: '#f2efe8', text: 'ORBITAL', sub: 'MOTORWORKS', style: 'solid' },
  { bg: '#dfa51f', fg: '#131518', accent: '#131518', text: 'SOLARIS', sub: 'RACING', style: 'outline' },
  { bg: '#0f1113', fg: '#f2efe8', accent: '#c8202a', text: 'AQUILA', sub: 'CORSE · TOKYO', style: 'split' },
  { bg: '#1a1d20', fg: '#f2efe8', accent: '#ff4a1c', text: 'GRIPLAB', sub: 'COMPETITION TYRES', style: 'outline' },
]

export function makeBoardTexture(v: BoardVariant) {
  const W = 1024
  const H = 224
  const c = makeCanvas(W, H)
  const ctx = c.getContext('2d')!
  ctx.fillStyle = v.bg
  ctx.fillRect(0, 0, W, H)

  if (v.style === 'split') {
    ctx.fillStyle = v.accent
    ctx.beginPath()
    ctx.moveTo(W * 0.7, 0)
    ctx.lineTo(W, 0)
    ctx.lineTo(W, H)
    ctx.lineTo(W * 0.82, H)
    ctx.closePath()
    ctx.fill()
  }
  if (v.style === 'outline') {
    ctx.strokeStyle = v.accent
    ctx.lineWidth = 8
    ctx.strokeRect(14, 14, W - 28, H - 28)
  }
  // racing slash motif
  ctx.fillStyle = v.accent
  for (let i = 0; i < 3; i++) {
    ctx.save()
    ctx.translate(W - 90 - i * 34, 0)
    ctx.transform(1, 0, -0.45, 1, 0, 0)
    ctx.fillRect(0, v.style === 'split' ? H * 0.55 : 0, 14, H)
    ctx.restore()
  }
  ctx.fillStyle = v.fg
  ctx.textBaseline = 'middle'
  ctx.font = 'italic 900 112px "Barlow Condensed", "Arial Narrow", Impact, sans-serif'
  ctx.fillText(v.text, 46, H * 0.44)
  if (v.sub) {
    ctx.fillStyle = v.fg
    ctx.globalAlpha = 0.88
    ctx.font = '600 30px "Manrope", Arial, sans-serif'
    const sub = v.sub.split('').join('\u2009')
    ctx.fillText(sub, 50, H * 0.8)
    ctx.globalAlpha = 1
  }
  return canvasTexture(c, { srgb: true, anisotropy: 8 })
}

export function makeNumberTexture(number: string, team: string, color: string, accent: string) {
  const W = 512
  const H = 384
  const c = makeCanvas(W, H)
  const ctx = c.getContext('2d')!
  ctx.clearRect(0, 0, W, H)
  // short angled panel behind number
  ctx.fillStyle = 'rgba(10,11,13,0.0)'
  ctx.strokeStyle = color
  ctx.lineWidth = 16
  ctx.beginPath()
  ctx.moveTo(26, 40)
  ctx.lineTo(W - 40, 40)
  ctx.stroke()
  ctx.fillStyle = color
  ctx.textBaseline = 'middle'
  ctx.font = 'italic 900 260px "Barlow Condensed", "Arial Narrow", Impact, sans-serif'
  const tw = ctx.measureText(number).width
  ctx.fillText(number, (W - tw) / 2, H * 0.47)
  ctx.fillStyle = accent
  ctx.fillRect(W * 0.3, H * 0.78, W * 0.4, 10)
  ctx.fillStyle = color
  ctx.font = '800 36px "Barlow Condensed", "Arial Narrow", sans-serif'
  ctx.textAlign = 'center'
  ctx.fillText(team, W / 2, H * 0.9)
  ctx.textAlign = 'left'
  return canvasTexture(c, { srgb: true, anisotropy: 8 })
}

export function makePitSignTexture(text: string, inverted = false) {
  const W = 512
  const H = 128
  const c = makeCanvas(W, H)
  const ctx = c.getContext('2d')!
  ctx.fillStyle = inverted ? '#ff4a1c' : '#101214'
  ctx.fillRect(0, 0, W, H)
  ctx.fillStyle = inverted ? '#0c0d0f' : '#f2efe8'
  ctx.font = 'italic 900 78px "Barlow Condensed", "Arial Narrow", Impact, sans-serif'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, 28, H * 0.52)
  return canvasTexture(c, { srgb: true, anisotropy: 8 })
}

export function makeSoftDiscTexture(inner = 'rgba(255,255,255,1)', outer = 'rgba(255,255,255,0)') {
  const S = 128
  const c = makeCanvas(S, S)
  const ctx = c.getContext('2d')!
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2)
  g.addColorStop(0, inner)
  g.addColorStop(0.5, inner.replace(/[\d.]+\)$/, '0.45)'))
  g.addColorStop(1, outer)
  ctx.fillStyle = g
  ctx.fillRect(0, 0, S, S)
  return canvasTexture(c, { srgb: true })
}
