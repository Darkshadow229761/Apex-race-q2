import * as THREE from 'three'
import { clamp } from './config'

/**
 * GPU rainfall: a single LineSegments draw call of camera-centred streaks. Drop positions are
 * wrapped around the camera inside the vertex shader, so the volume is effectively infinite and
 * costs nothing on the CPU. Intensity fades the whole system in and out with the weather.
 */
export class RainSystem {
  readonly object: THREE.LineSegments
  private readonly material: THREE.ShaderMaterial
  private time = 0

  constructor(scene: THREE.Scene, count = 2400) {
    const geometry = new THREE.BufferGeometry()
    const seeds = new Float32Array(count * 2 * 3)
    const ends = new Float32Array(count * 2)
    const speeds = new Float32Array(count * 2)
    for (let i = 0; i < count; i++) {
      const sx = Math.random()
      const sy = Math.random()
      const sz = Math.random()
      const sp = 0.7 + Math.random() * 0.9
      for (let k = 0; k < 2; k++) {
        const j = i * 2 + k
        seeds[j * 3] = sx
        seeds[j * 3 + 1] = sy
        seeds[j * 3 + 2] = sz
        ends[j] = k
        speeds[j] = sp
      }
    }
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 2 * 3), 3))
    geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 3))
    geometry.setAttribute('aEnd', new THREE.BufferAttribute(ends, 1))
    geometry.setAttribute('aSpeed', new THREE.BufferAttribute(speeds, 1))

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uCenter: { value: new THREE.Vector3() },
        uArea: { value: new THREE.Vector3(64, 34, 64) },
        uWind: { value: new THREE.Vector2(0.13, 0.06) },
        uIntensity: { value: 0 },
        uColor: { value: new THREE.Color(0.74, 0.82, 0.96) },
      },
      vertexShader: /* glsl */ `
        attribute vec3 aSeed;
        attribute float aEnd;
        attribute float aSpeed;
        uniform float uTime;
        uniform vec3 uCenter;
        uniform vec3 uArea;
        uniform vec2 uWind;
        uniform float uIntensity;
        varying float vAlpha;
        void main() {
          float fallSpeed = 17.0 + aSpeed * 15.0;
          float fall = fract(aSeed.y - (uTime * fallSpeed) / uArea.y);
          vec3 p;
          p.x = (aSeed.x - 0.5) * uArea.x + uWind.x * fall * uArea.y;
          p.z = (aSeed.z - 0.5) * uArea.z + uWind.y * fall * uArea.y;
          p.y = (fall - 0.35) * uArea.y;
          vec3 world = p + uCenter;
          float len = (0.85 + aSpeed * 0.85) * mix(0.55, 1.15, uIntensity);
          world.y += aEnd * len;
          world.x += uWind.x * aEnd * len;
          world.z += uWind.y * aEnd * len;
          vAlpha = (1.0 - aEnd * 0.8) * uIntensity;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(world, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        varying float vAlpha;
        void main() {
          if (vAlpha < 0.004) discard;
          gl_FragColor = vec4(uColor, vAlpha * 0.42);
        }
      `,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
      fog: false,
    })

    this.object = new THREE.LineSegments(geometry, this.material)
    this.object.frustumCulled = false
    this.object.renderOrder = 9
    this.object.visible = false
    this.object.name = 'rain'
    scene.add(this.object)
  }

  update(dt: number, camera: THREE.Camera, intensity: number) {
    this.time += dt
    const amount = clamp(intensity, 0, 1)
    this.object.visible = amount > 0.01
    if (!this.object.visible) return
    const u = this.material.uniforms
    u.uTime.value = this.time
    u.uCenter.value.copy(camera.position)
    u.uIntensity.value = amount
    const gust = Math.sin(this.time * 0.37) * 0.05
    ;(u.uWind.value as THREE.Vector2).set(0.13 + gust, 0.06 + gust * 0.4)
  }

  dispose() {
    this.object.removeFromParent()
    this.object.geometry.dispose()
    this.material.dispose()
  }
}
