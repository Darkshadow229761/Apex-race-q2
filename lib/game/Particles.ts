import * as THREE from 'three'
import { clamp } from './config'

export interface EmitOptions {
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  size: number
  growth?: number
  life: number
  color: THREE.Color | [number, number, number]
  alpha?: number
  gravity?: number
  drag?: number
  fadeIn?: number
}

const VERT = /* glsl */ `
  attribute float aSize;
  attribute float aAlpha;
  attribute vec3 aColor;
  uniform float uScale;
  varying float vAlpha;
  varying vec3 vColor;
  void main() {
    vColor = aColor;
    vAlpha = aAlpha;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * uScale / max(0.2, -mv.z);
    gl_Position = projectionMatrix * mv;
  }
`

const FRAG = /* glsl */ `
  uniform float uSoftness;
  varying float vAlpha;
  varying vec3 vColor;
  void main() {
    vec2 p = gl_PointCoord - 0.5;
    float d = clamp(length(p) * 2.0, 0.0, 1.0);
    float a = pow(1.0 - d, uSoftness);
    if (a * vAlpha < 0.002) discard;
    gl_FragColor = vec4(vColor, a * vAlpha);
  }
`

export class ParticleSystem {
  readonly points: THREE.Points
  private material: THREE.ShaderMaterial
  private max: number
  private cursor = 0
  private positions: Float32Array
  private colors: Float32Array
  private sizes: Float32Array
  private alphas: Float32Array
  private vel: Float32Array
  private life: Float32Array
  private maxLife: Float32Array
  private baseSize: Float32Array
  private growth: Float32Array
  private baseAlpha: Float32Array
  private gravity: Float32Array
  private drag: Float32Array
  private fadeIn: Float32Array
  private geometry: THREE.BufferGeometry

  constructor(scene: THREE.Scene, max: number, additive: boolean, softness = 1.5) {
    this.max = max
    this.positions = new Float32Array(max * 3)
    this.colors = new Float32Array(max * 3)
    this.sizes = new Float32Array(max)
    this.alphas = new Float32Array(max)
    this.vel = new Float32Array(max * 3)
    this.life = new Float32Array(max)
    this.maxLife = new Float32Array(max)
    this.baseSize = new Float32Array(max)
    this.growth = new Float32Array(max)
    this.baseAlpha = new Float32Array(max)
    this.gravity = new Float32Array(max)
    this.drag = new Float32Array(max)
    this.fadeIn = new Float32Array(max)

    this.geometry = new THREE.BufferGeometry()
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3))
    this.geometry.setAttribute('aColor', new THREE.BufferAttribute(this.colors, 3))
    this.geometry.setAttribute('aSize', new THREE.BufferAttribute(this.sizes, 1))
    this.geometry.setAttribute('aAlpha', new THREE.BufferAttribute(this.alphas, 1))

    this.material = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: {
        uScale: { value: 700 },
        uSoftness: { value: softness },
      },
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    })
    this.points = new THREE.Points(this.geometry, this.material)
    this.points.frustumCulled = false
    this.points.renderOrder = additive ? 8 : 7
    scene.add(this.points)
  }

  emit(o: EmitOptions) {
    const i = this.cursor
    this.cursor = (this.cursor + 1) % this.max
    this.positions[i * 3] = o.x
    this.positions[i * 3 + 1] = o.y
    this.positions[i * 3 + 2] = o.z
    this.vel[i * 3] = o.vx
    this.vel[i * 3 + 1] = o.vy
    this.vel[i * 3 + 2] = o.vz
    this.life[i] = o.life
    this.maxLife[i] = o.life
    this.baseSize[i] = o.size
    this.growth[i] = o.growth ?? 0.6
    this.baseAlpha[i] = o.alpha ?? 0.6
    this.gravity[i] = o.gravity ?? 0
    this.drag[i] = o.drag ?? 1.2
    this.fadeIn[i] = o.fadeIn ?? 0.08
    const c = o.color
    if (Array.isArray(c)) {
      this.colors[i * 3] = c[0]
      this.colors[i * 3 + 1] = c[1]
      this.colors[i * 3 + 2] = c[2]
    } else {
      this.colors[i * 3] = c.r
      this.colors[i * 3 + 1] = c.g
      this.colors[i * 3 + 2] = c.b
    }
    this.sizes[i] = o.size
    this.alphas[i] = 0
  }

  update(dt: number, camera: THREE.PerspectiveCamera, drawingBufferHeight: number) {
    this.material.uniforms.uScale.value = drawingBufferHeight / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2))
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) {
        this.alphas[i] = 0
        continue
      }
      this.life[i] -= dt
      if (this.life[i] <= 0) {
        this.alphas[i] = 0
        this.life[i] = 0
        continue
      }
      const k = Math.exp(-this.drag[i] * dt)
      const vy = this.vel[i * 3 + 1] + this.gravity[i] * dt
      this.vel[i * 3] *= k
      this.vel[i * 3 + 1] = vy * k
      this.vel[i * 3 + 2] *= k
      this.positions[i * 3] += this.vel[i * 3] * dt
      this.positions[i * 3 + 1] += this.vel[i * 3 + 1] * dt
      this.positions[i * 3 + 2] += this.vel[i * 3 + 2] * dt

      const t = 1 - this.life[i] / this.maxLife[i]
      const age = 1 - this.life[i] / this.maxLife[i]
      const grow = 1 + this.growth[i] * age
      this.sizes[i] = this.baseSize[i] * grow
      const fade = clamp(age / Math.max(0.001, this.fadeIn[i]), 0, 1) * (1 - age) * (1 - age * 0.35)
      this.alphas[i] = this.baseAlpha[i] * fade
      void t
    }
    const attrs = this.geometry.attributes
    attrs.position.needsUpdate = true
    attrs.aColor.needsUpdate = true
    attrs.aSize.needsUpdate = true
    attrs.aAlpha.needsUpdate = true
  }
}
