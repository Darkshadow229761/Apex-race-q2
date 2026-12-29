import * as THREE from 'three'

/**
 * Dynamic reflection probe: a tiny cube camera that re-renders the neighbourhood of the
 * player's car a few times per second. Its cube target is attached to the car's PBR
 * materials as `envMap`, so paint, glass and chrome pick up the grandstands, buildings,
 * terrain and sky that are actually around the car instead of a frozen sky-only probe.
 *
 * Three bumps `pmremVersion` on the cube target every update, which makes it re-filter
 * the env map in place, so swapping the texture never recompiles a shader.
 */
export class ReflectionProbe {
  readonly texture: THREE.Texture
  private readonly target: THREE.WebGLCubeRenderTarget
  private readonly camera: THREE.CubeCamera
  private readonly hidden: THREE.Object3D[] = []
  private timer = 0
  private interval = 0.22
  private ready = false

  constructor(size: number, near: number, far: number) {
    this.target = new THREE.WebGLCubeRenderTarget(size, {
      generateMipmaps: false,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    })
    this.camera = new THREE.CubeCamera(near, far, this.target)
    this.texture = this.target.texture
  }

  /** Seconds between refreshes. Raise it when the frame budget gets tight. */
  setInterval(seconds: number) {
    this.interval = Math.max(0.06, seconds)
  }

  setFar(far: number) {
    for (const cam of this.camera.children) {
      if ((cam as THREE.PerspectiveCamera).isPerspectiveCamera) {
        const pc = cam as THREE.PerspectiveCamera
        if (pc.far !== far) {
          pc.far = far
          pc.updateProjectionMatrix()
        }
      }
    }
  }

  /** Force a refresh on the next update call. */
  markDirty() {
    this.timer = this.interval
  }

  get hasRendered() {
    return this.ready
  }

  update(dt: number, renderer: THREE.WebGLRenderer, scene: THREE.Scene, focus: THREE.Vector3, hide: THREE.Object3D[]) {
    this.timer += dt
    if (this.timer < this.interval) return false
    this.timer = 0
    this.render(renderer, scene, focus, hide)
    return true
  }

  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, focus: THREE.Vector3, hide: THREE.Object3D[]) {
    const prevTarget = renderer.getRenderTarget()
    const prevAutoShadow = renderer.shadowMap.autoUpdate
    // The six faces can reuse the shadow map already rendered for the main view.
    renderer.shadowMap.autoUpdate = false
    for (const o of hide) {
      if (o.visible) {
        o.visible = false
        this.hidden.push(o)
      }
    }
    this.camera.position.copy(focus)
    this.camera.updateMatrixWorld(true)
    try {
      this.camera.update(renderer, scene)
    } finally {
      for (const o of this.hidden) o.visible = true
      this.hidden.length = 0
      renderer.shadowMap.autoUpdate = prevAutoShadow
      renderer.setRenderTarget(prevTarget)
    }
    this.ready = true
  }

  dispose() {
    this.target.dispose()
  }
}
