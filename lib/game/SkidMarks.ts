import * as THREE from 'three'

interface PrevPoint {
  x: number
  y: number
  z: number
  active: boolean
}

/** A ring buffer of tyre-mark quads laid directly on the road surface. */
export class SkidMarks {
  readonly mesh: THREE.Mesh
  private max: number
  private cursor = 0
  private positions: Float32Array
  private geometry: THREE.BufferGeometry
  private prev = new Map<number, PrevPoint>()

  clear() {
    this.prev.clear()
  }
  private dirty = false

  constructor(scene: THREE.Scene, maxQuads = 1100) {
    this.max = maxQuads
    this.positions = new Float32Array(maxQuads * 4 * 3)
    for (let i = 0; i < this.positions.length; i += 3) {
      this.positions[i + 1] = -1000
    }
    const colors = new Float32Array(maxQuads * 4 * 3)
    for (let i = 0; i < colors.length; i += 3) {
      colors[i] = 0.015
      colors[i + 1] = 0.015
      colors[i + 2] = 0.018
    }
    const indices = new Uint32Array(maxQuads * 6)
    for (let q = 0; q < maxQuads; q++) {
      const v = q * 4
      indices[q * 6] = v
      indices[q * 6 + 1] = v + 1
      indices[q * 6 + 2] = v + 2
      indices[q * 6 + 3] = v
      indices[q * 6 + 4] = v + 2
      indices[q * 6 + 5] = v + 3
    }
    this.geometry = new THREE.BufferGeometry()
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3))
    this.geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    this.geometry.setIndex(new THREE.BufferAttribute(indices, 1))
    this.geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 5000)

    const mat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.4,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    })
    this.mesh = new THREE.Mesh(this.geometry, mat)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 3
    scene.add(this.mesh)
  }

  /** Add/continue a strip for the given wheel id. Call with active=false when the wheel grips again. */
  add(id: number, x: number, y: number, z: number, width: number, active: boolean) {
    const p = this.prev.get(id)
    if (!active) {
      if (p) p.active = false
      return
    }
    if (!p) {
      this.prev.set(id, { x, y, z, active: true })
      return
    }
    if (!p.active) {
      p.x = x
      p.y = y
      p.z = z
      p.active = true
      return
    }
    const dx = x - p.x
    const dz = z - p.z
    const dist = Math.hypot(dx, dz)
    if (dist < 0.18) return
    if (dist > 5) {
      p.x = x
      p.y = y
      p.z = z
      return
    }
    const nx = -dz / dist
    const nz = dx / dist
    const hw = width * 0.5
    const q = this.cursor
    this.cursor = (this.cursor + 1) % this.max
    const base = q * 12
    const A = this.positions
    const yA = p.y + 0.062
    const yB = y + 0.062
    A[base] = p.x + nx * hw
    A[base + 1] = yA
    A[base + 2] = p.z + nz * hw
    A[base + 3] = p.x - nx * hw
    A[base + 4] = yA
    A[base + 5] = p.z - nz * hw
    A[base + 6] = x - nx * hw
    A[base + 7] = yB
    A[base + 8] = z - nz * hw
    A[base + 9] = x + nx * hw
    A[base + 10] = yB
    A[base + 11] = z + nz * hw
    p.x = x
    p.y = y
    p.z = z
    this.dirty = true
  }

  update() {
    if (this.dirty) {
      ;(this.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true
      this.dirty = false
    }
  }
}
