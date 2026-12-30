import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { clamp, makeRng } from './config'

export interface GrandstandInfo {
  /** World origin of the stand (track point minus 0.35 y). */
  x: number
  y: number
  z: number
  yaw: number
  side: number
  xFront: number
  D: number
  H: number
  rows: number
  length: number
}

interface Spectator {
  x: number
  y: number
  z: number
  yaw: number
  phase: number
  style: 0 | 1 | 2 | 3
  energy: number
  scale: number
  hairMul: number
}

interface WaveFlag {
  mesh: THREE.Mesh
  base: Float32Array
  phase: number
  amp: number
}

const UP = new THREE.Vector3(0, 1, 0)
const ARM_DOWN = new THREE.Vector3(0, -1, 0)

const CLOTHING = [
  0xd93a2b, 0xf2c14e, 0x2f6fd0, 0x2f9e6a, 0xe8e4dc, 0x7a3ea8, 0xff7a1c, 0x2b2f36, 0x3fa7e0, 0xe05a8a, 0x9bd16a, 0xefd2b0,
]
const PANTS = [0x1f242b, 0x2c3a52, 0x3d3128, 0x4a4f57, 0x1a1d21, 0x5a4632]
const SKIN = [0xf2d0b4, 0xe8bc98, 0xc98d64, 0x9a6642, 0x6f472c, 0x4d3120, 0xf6dcc4]
const HAIR = [0x161311, 0x2d1f15, 0x4a2f1c, 0x7b5631, 0xc9a055, 0x9a9a9a, 0x3b3b3b]
const FLAGS = [0xff4a1c, 0xf2efe8, 0x1d6fd1, 0xe7bd3f, 0xb91f28]

function makeFaceTexture(): THREE.Texture {
  const S = 256
  const c = document.createElement('canvas')
  c.width = S
  c.height = S / 2
  const ctx = c.getContext('2d')!
  // White base so the per-instance skin colour tints the whole head consistently.
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, c.width, c.height)
  const cx = 64 // u = 0.25 lands on the face after the geometry rotation
  const cy = 64
  ctx.fillStyle = 'rgba(0,0,0,0.06)'
  ctx.beginPath()
  ctx.ellipse(cx - 19, cy + 8, 8, 13, 0, 0, Math.PI * 2)
  ctx.ellipse(cx + 19, cy + 8, 8, 13, 0, 0, Math.PI * 2)
  ctx.fill()
  // brows
  ctx.strokeStyle = 'rgba(34,21,15,0.85)'
  ctx.lineWidth = 2.6
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(cx - 15, cy - 11)
  ctx.quadraticCurveTo(cx - 9.5, cy - 14, cx - 4, cy - 11.5)
  ctx.moveTo(cx + 15, cy - 11)
  ctx.quadraticCurveTo(cx + 9.5, cy - 14, cx + 4, cy - 11.5)
  ctx.stroke()
  // eyes
  ctx.fillStyle = 'rgba(18,13,11,0.94)'
  ctx.beginPath()
  ctx.ellipse(cx - 9.5, cy - 5, 4.2, 2.6, 0, 0, Math.PI * 2)
  ctx.ellipse(cx + 9.5, cy - 5, 4.2, 2.6, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = 'rgba(255,255,255,0.8)'
  ctx.beginPath()
  ctx.arc(cx - 8.4, cy - 5.8, 0.9, 0, Math.PI * 2)
  ctx.arc(cx + 10.6, cy - 5.8, 0.9, 0, Math.PI * 2)
  ctx.fill()
  // nose contour
  ctx.strokeStyle = 'rgba(70,42,30,0.3)'
  ctx.lineWidth = 1.6
  ctx.beginPath()
  ctx.moveTo(cx - 1, cy - 3)
  ctx.lineTo(cx - 2, cy + 6)
  ctx.quadraticCurveTo(cx, cy + 8.5, cx + 2.5, cy + 6)
  ctx.stroke()
  // mouth / lips
  ctx.fillStyle = 'rgba(112,40,42,0.78)'
  ctx.beginPath()
  ctx.ellipse(cx, cy + 14.5, 6.8, 2.6, 0, 0, Math.PI * 2)
  ctx.fill()
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.wrapS = THREE.RepeatWrapping
  tex.anisotropy = 4
  return tex
}

function makeBannerTexture(bg: string, accent: string, text: string): THREE.Texture {
  const c = document.createElement('canvas')
  c.width = 512
  c.height = 96
  const ctx = c.getContext('2d')!
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, 512, 96)
  ctx.fillStyle = accent
  ctx.fillRect(0, 0, 512, 9)
  ctx.fillRect(0, 87, 512, 9)
  ctx.globalAlpha = 0.16
  for (let x = -40; x < 560; x += 64) {
    ctx.beginPath()
    ctx.moveTo(x, 96)
    ctx.lineTo(x + 34, 0)
    ctx.lineTo(x + 58, 0)
    ctx.lineTo(x + 24, 96)
    ctx.fill()
  }
  ctx.globalAlpha = 1
  ctx.fillStyle = '#ffffff'
  ctx.font = '700 50px "Arial Narrow", Arial, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, 256, 50)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}

/**
 * 3D grandstand crowd. Every spectator is drawn through six InstancedMeshes (legs, torso,
 * head with painted facial features, hair, two arms) so the whole audience costs a handful
 * of draw calls. Spectators near the camera animate cheering / clapping / waving arms, while
 * distant rows keep a static pose (automatic LOD by distance).
 */
export class SpectatorCrowd {
  readonly group = new THREE.Group()
  private readonly people: Spectator[] = []
  private readonly animated: number[] = []
  private readonly torso: THREE.InstancedMesh
  private readonly legs: THREE.InstancedMesh
  private readonly head: THREE.InstancedMesh
  private readonly hair: THREE.InstancedMesh
  private readonly armL: THREE.InstancedMesh
  private readonly armR: THREE.InstancedMesh
  private readonly flags: WaveFlag[] = []
  private time = 0

  private readonly m = new THREE.Matrix4()
  private readonly q = new THREE.Quaternion()
  private readonly p3 = new THREE.Vector3()
  private readonly s3 = new THREE.Vector3()
  private readonly dir = new THREE.Vector3()
  private readonly col = new THREE.Color()

  constructor(scene: THREE.Scene, stands: GrandstandInfo[], budget: number) {
    this.group.name = 'spectators'
    scene.add(this.group)

    const rng = makeRng(20260417)
    const fill = clamp(budget, 0.3, 1) * 0.4

    stands.forEach((stand, standIdx) => {
      const stepH = stand.H / stand.rows
      const perRow = Math.max(3, Math.round(stand.length / 0.95))
      const cap = Math.max(20, Math.round(stand.rows * perRow * fill))
      const before = this.people.length
      for (let r = 0; r < stand.rows; r++) {
        for (let k = 0; k < perRow; k++) {
          if (this.people.length - before >= cap) break
          if (rng() > 0.62) continue
          const localX = stand.xFront + stand.side * stand.D * ((r + 0.5) / stand.rows)
          const localZ = -stand.length / 2 + 0.6 + (k * (stand.length - 1.2)) / Math.max(1, perRow - 1) + (rng() - 0.5) * 0.32
          const cs = Math.cos(stand.yaw)
          const sn = Math.sin(stand.yaw)
          const wx = stand.x + localX * cs + localZ * sn
          const wz = stand.z - localX * sn + localZ * cs
          const wy = stand.y + stepH * (r + 1)
          const roll = rng()
          const style: Spectator['style'] = roll < 0.3 ? 0 : roll < 0.54 ? 1 : roll < 0.7 ? 2 : 3
          const facing = stand.yaw + (stand.side > 0 ? 0 : Math.PI) + (rng() - 0.5) * 0.5
          this.people.push({
            x: wx,
            y: wy,
            z: wz,
            yaw: facing,
            phase: rng() * Math.PI * 2,
            style,
            energy: 0.45 + rng() * 0.9,
            scale: 0.92 + rng() * 0.16,
            hairMul: rng() < 0.18 ? 0.55 : 0.86 + rng() * 0.3,
          })
        }
        if (this.people.length - before >= cap) break
      }
      void standIdx
    })

    const count = Math.max(1, this.people.length)

    const legGeo = (() => {
      const l = new THREE.CylinderGeometry(0.068, 0.06, 0.52, 5)
      l.translate(0, 0.27, -0.085)
      const r = l.clone()
      r.translate(0, 0, 0.17)
      return mergeGeometries([l, r], false)!
    })()
    const torsoGeo = new THREE.CylinderGeometry(0.185, 0.155, 0.62, 7)
    torsoGeo.translate(0, 0.77, 0)
    torsoGeo.scale(0.72, 1, 1.08)

    const headGeo = new THREE.SphereGeometry(0.125, 9, 7)
    headGeo.rotateY(-Math.PI / 2) // painted face (u = 0.25, +Z) now looks toward -X
    headGeo.translate(0, 1.21, 0)

    const hairGeo = (() => {
      const cap = new THREE.SphereGeometry(0.136, 9, 5, 0, Math.PI * 2, 0, Math.PI * 0.58)
      cap.translate(0, 1.215, 0)
      const back = new THREE.CylinderGeometry(0.104, 0.086, 0.34, 7)
      back.translate(0.062, 1.09, 0)
      back.scale(1, 1, 1.16)
      return mergeGeometries([cap, back], false)!
    })()

    const armGeo = new THREE.CylinderGeometry(0.05, 0.062, 0.5, 5)
    armGeo.translate(0, -0.25, 0)

    const clothMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88, metalness: 0.0, envMapIntensity: 0.25 })
    const skinMat = new THREE.MeshStandardMaterial({ map: makeFaceTexture(), color: 0xffffff, roughness: 0.72, metalness: 0.0, envMapIntensity: 0.3 })
    const hairMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.82, metalness: 0.0, envMapIntensity: 0.3 })

    this.legs = new THREE.InstancedMesh(legGeo, clothMat, count)
    this.torso = new THREE.InstancedMesh(torsoGeo, clothMat, count)
    this.head = new THREE.InstancedMesh(headGeo, skinMat, count)
    this.hair = new THREE.InstancedMesh(hairGeo, hairMat, count)
    this.armL = new THREE.InstancedMesh(armGeo, clothMat, count)
    this.armR = new THREE.InstancedMesh(armGeo, clothMat, count)
    for (const mesh of [this.legs, this.torso, this.head, this.hair, this.armL, this.armR]) {
      mesh.frustumCulled = false
      mesh.castShadow = false
      mesh.receiveShadow = false
      this.group.add(mesh)
    }
    this.torso.castShadow = true
    this.head.castShadow = true

    const pick = <T,>(arr: T[]) => arr[Math.floor(rng() * arr.length) % arr.length]
    for (let i = 0; i < this.people.length; i++) {
      const s = this.people[i]
      const shirt = new THREE.Color(pick(CLOTHING))
      const sleeve = shirt.clone().lerp(new THREE.Color(0xffffff), 0.18)
      this.legs.setColorAt(i, this.col.setHex(pick(PANTS)))
      this.torso.setColorAt(i, shirt)
      this.armL.setColorAt(i, sleeve)
      this.armR.setColorAt(i, sleeve)
      this.head.setColorAt(i, this.col.setHex(pick(SKIN)))
      const capColor = rng() < 0.16 ? new THREE.Color(pick(CLOTHING)) : null
      this.hair.setColorAt(i, capColor ? capColor : this.col.setHex(pick(HAIR)))
      this.setBody(i, s)
      this.setArm(this.armL, i, s, -1, 0)
      this.setArm(this.armR, i, s, 1, 0)
      if (s.style !== 3) this.animated.push(i)
    }
    for (const mesh of [this.legs, this.torso, this.head, this.hair, this.armL, this.armR]) {
      mesh.instanceMatrix.needsUpdate = true
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    }

    this.buildFlagsAndBanners(stands)
  }

  private setBody(i: number, s: Spectator) {
    this.q.setFromAxisAngle(UP, s.yaw)
    this.s3.set(s.scale, s.scale, s.scale)
    this.p3.set(s.x, s.y, s.z)
    this.m.compose(this.p3, this.q, this.s3)
    this.legs.setMatrixAt(i, this.m)
    this.torso.setMatrixAt(i, this.m)
    this.head.setMatrixAt(i, this.m)
    this.s3.set(s.scale, s.scale * s.hairMul, s.scale)
    this.m.compose(this.p3, this.q, this.s3)
    this.hair.setMatrixAt(i, this.m)
  }

  private poseArm(s: Spectator, side: number, time: number, out: THREE.Vector3) {
    const ph = s.phase
    const e = s.energy
    let f = 0
    let u = -0.97
    let l = side * 0.12
    if (s.style === 0) {
      const w = Math.sin(time * (2.6 + e * 2.2) + ph)
      f = 0.24 + w * 0.14
      u = 0.86 + Math.abs(w) * 0.08
      l = side * (0.33 + 0.12 * Math.sin(time * 3.4 + ph * 1.9))
    } else if (s.style === 1) {
      const c = 0.5 + 0.5 * Math.sin(time * (8.5 + e * 4) + ph)
      f = 0.82
      u = 0.3 + c * 0.14
      l = side * (0.1 + (1 - c) * 0.45)
    } else if (s.style === 2) {
      if (side > 0) {
        f = 0.2
        u = 0.86
        l = 0.28 + 0.38 * Math.sin(time * 5.4 + ph)
      } else {
        f = 0.08
        u = -0.96
        l = -0.14 + 0.04 * Math.sin(time * 2.2 + ph)
      }
    } else {
      const w = Math.sin(time * 1.7 + ph)
      f = 0.06 + w * 0.02
      u = -0.97
      l = side * (0.13 + 0.02 * w)
    }
    // local vector: forward = -X (toward the track), lateral = Z; rotate into world space
    const lx = -f
    const lz = l
    const c = Math.cos(s.yaw)
    const sn = Math.sin(s.yaw)
    out.set(lx * c + lz * sn, u, -lx * sn + lz * c).normalize()
  }

  private setArm(mesh: THREE.InstancedMesh, i: number, s: Spectator, side: number, time: number) {
    this.poseArm(s, side, time, this.dir)
    const c = Math.cos(s.yaw)
    const sn = Math.sin(s.yaw)
    const lz = side * 0.235 * s.scale
    this.p3.set(s.x + lz * sn, s.y + 1.02 * s.scale, s.z + lz * c)
    this.q.setFromUnitVectors(ARM_DOWN, this.dir)
    this.s3.setScalar(s.scale)
    this.m.compose(this.p3, this.q, this.s3)
    mesh.setMatrixAt(i, this.m)
  }

  private buildFlagsAndBanners(stands: GrandstandInfo[]) {
    const rng = makeRng(7717)
    const steel = new THREE.MeshStandardMaterial({ color: 0xb9bdc2, roughness: 0.4, metalness: 0.8 })
    const poleGeo = new THREE.CylinderGeometry(0.045, 0.06, 4.4, 6)
    const bannerColors: [string, string, string][] = [
      ['#12141a', '#ff4a1c', 'APEX RACING'],
      ['#ff4a1c', '#f2efe8', 'VALE CIRCUIT'],
      ['#123a6e', '#f2c14e', 'VELOCE CORSE'],
      ['#e8e4dc', '#12141a', 'NORDLICHT'],
      ['#0f5a3c', '#e7bd3f', 'KESTREL GP'],
    ]
    const bannerMats = bannerColors.map(
      ([bg, accent, text]) =>
        new THREE.MeshStandardMaterial({
          map: makeBannerTexture(bg, accent, text),
          roughness: 0.62,
          metalness: 0.05,
          side: THREE.DoubleSide,
          emissive: 0xffffff,
          emissiveIntensity: 0.06,
        }),
    )

    stands.forEach((stand, idx) => {
      const sg = new THREE.Group()
      sg.position.set(stand.x, stand.y, stand.z)
      sg.rotation.y = stand.yaw
      this.group.add(sg)

      const roofY = stand.H + 4.4
      const roofFrontX = stand.xFront - stand.side * 3.0
      const flagCount = Math.max(2, Math.round(stand.length / 15))
      for (let k = 0; k < flagCount; k++) {
        const z = -stand.length / 2 + 3.5 + (k * (stand.length - 7)) / Math.max(1, flagCount - 1)
        const pole = new THREE.Mesh(poleGeo, steel)
        pole.position.set(roofFrontX, roofY + 2.2, z)
        pole.castShadow = true
        sg.add(pole)
        const geo = new THREE.PlaneGeometry(2.7, 1.5, 10, 5)
        geo.translate(1.35, 0, 0)
        geo.rotateY(Math.PI / 2)
        const base = (geo.attributes.position.array as Float32Array).slice()
        const mat = new THREE.MeshStandardMaterial({
          color: FLAGS[(k + idx) % FLAGS.length],
          roughness: 0.82,
          metalness: 0,
          side: THREE.DoubleSide,
        })
        const mesh = new THREE.Mesh(geo, mat)
        mesh.position.set(roofFrontX, roofY + 3.7, z)
        mesh.castShadow = false
        sg.add(mesh)
        this.flags.push({ mesh, base, phase: rng() * Math.PI * 2, amp: 0.28 + rng() * 0.16 })
      }

      // draped sponsor banners along the front rail
      const bannerCount = Math.max(1, Math.round(stand.length / 24))
      for (let k = 0; k < bannerCount; k++) {
        const w = Math.min(stand.length * 0.44, 22)
        const z = -stand.length / 2 + (stand.length / bannerCount) * (k + 0.5)
        const banner = new THREE.Mesh(new THREE.PlaneGeometry(w, 1.05), bannerMats[(idx * 2 + k) % bannerMats.length])
        banner.position.set(stand.xFront - stand.side * 0.42, 1.24, z)
        banner.rotation.y = -stand.side * (Math.PI / 2)
        sg.add(banner)
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.2, w + 0.3), steel)
        rail.position.set(stand.xFront - stand.side * 0.47, 1.22, z)
        sg.add(rail)
      }
    })
  }

  update(dt: number, camera: THREE.Camera) {
    this.time += dt
    const t = this.time
    const cx = camera.position.x
    const cy = camera.position.y
    const cz = camera.position.z
    const nearSq = 85 * 85
    let dirty = false
    for (let k = 0; k < this.animated.length; k++) {
      const i = this.animated[k]
      const s = this.people[i]
      const dx = s.x - cx
      const dy = s.y - cy
      const dz = s.z - cz
      // Distance LOD: only rows close to the camera update animated arms.
      if (dx * dx + dy * dy * 0.4 + dz * dz > nearSq) continue
      this.setArm(this.armL, i, s, -1, t)
      this.setArm(this.armR, i, s, 1, t)
      dirty = true
    }
    if (dirty) {
      this.armL.instanceMatrix.needsUpdate = true
      this.armR.instanceMatrix.needsUpdate = true
    }
    for (const f of this.flags) {
      const attr = f.mesh.geometry.attributes.position as THREE.BufferAttribute
      const arr = attr.array as Float32Array
      const base = f.base
      for (let j = 0; j < arr.length; j += 3) {
        const bz = base[j + 2]
        const along = clamp(-bz / 2.7, 0, 1)
        arr[j] = base[j] + Math.sin(bz * 2.1 + t * 7.2 + f.phase) * f.amp * along
        arr[j + 1] = base[j + 1] + Math.sin(bz * 1.7 + t * 5.1 + f.phase) * 0.12 * along
      }
      attr.needsUpdate = true
    }
  }
}
