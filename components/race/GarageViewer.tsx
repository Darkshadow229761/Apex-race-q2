'use client'

import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { createCarVisual, type CarVisual } from '@/lib/game/CarModel'
import { getPlayerConfig, type CarCustomization } from '@/lib/game/catalog'

interface GarageViewerProps {
  carId: string
  paintId: string
  custom?: CarCustomization
  /** Driver-eye view into the cabin instead of the exterior turntable. */
  interiorView?: boolean
  className?: string
}

/**
 * Self-contained studio renderer for the garage: hard-edged carbon studio with a
 * polished floor, emissive strip lighting and a rotatable show car.
 */
export function GarageViewer({ carId, paintId, custom, interiorView = false, className = '' }: GarageViewerProps) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const apiRef = useRef<{ setCar: (carId: string, paintId: string, custom?: CarCustomization) => void } | null>(null)
  const carIdRef = useRef(carId)
  const paintIdRef = useRef(paintId)
  const customRef = useRef<CarCustomization | undefined>(custom)
  const interiorRef = useRef(interiorView)
  const rotateRef = useRef<{ set: (rot: number) => void } | null>(null)
  const customKey = JSON.stringify(custom ?? {})

  useEffect(() => {
    const canvas = canvasRef.current
    const wrap = wrapRef.current
    if (!canvas || !wrap) return

    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
    } catch (err) {
      console.error('[v0] Garage studio failed to initialise', err)
      return
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75))
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.05
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFSoftShadowMap

    const scene = new THREE.Scene()
    scene.background = new THREE.Color(0x07080a)
    scene.fog = new THREE.FogExp2(0x07080a, 0.032)

    const pmrem = new THREE.PMREMGenerator(renderer)
    const room = new RoomEnvironment()
    const envRT = pmrem.fromScene(room, 0.04)
    scene.environment = envRT.texture
    scene.environmentIntensity = 0.62
    pmrem.dispose()
    room.dispose()

    const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 90)

    /* ---------------- studio shell ---------------- */
    const floorMat = new THREE.MeshPhysicalMaterial({
      color: 0x0c0e11,
      metalness: 0.84,
      roughness: 0.3,
      clearcoat: 0.9,
      clearcoatRoughness: 0.2,
      envMapIntensity: 0.8,
    })
    const floor = new THREE.Mesh(new THREE.CircleGeometry(12, 72), floorMat)
    floor.rotation.x = -Math.PI / 2
    floor.receiveShadow = true
    scene.add(floor)

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(4.36, 4.41, 96),
      new THREE.MeshBasicMaterial({ color: 0xe10600, transparent: true, opacity: 0.55, side: THREE.DoubleSide }),
    )
    ring.rotation.x = -Math.PI / 2
    ring.position.y = 0.012
    scene.add(ring)

    const ringOuter = new THREE.Mesh(
      new THREE.RingGeometry(4.48, 4.5, 96),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.14, side: THREE.DoubleSide }),
    )
    ringOuter.rotation.x = -Math.PI / 2
    ringOuter.position.y = 0.012
    scene.add(ringOuter)

    const wallMat = new THREE.MeshStandardMaterial({ color: 0x0b0d10, roughness: 0.86, metalness: 0.12 })
    const backWall = new THREE.Mesh(new THREE.BoxGeometry(44, 14, 0.6), wallMat)
    backWall.position.set(0, 5.2, -7.4)
    backWall.receiveShadow = true
    scene.add(backWall)

    const sideWallL = new THREE.Mesh(new THREE.BoxGeometry(22, 14, 0.6), wallMat)
    sideWallL.position.set(-10.6, 5.2, -0.6)
    sideWallL.rotation.y = 1.12
    sideWallL.receiveShadow = true
    scene.add(sideWallL)

    const sideWallR = new THREE.Mesh(new THREE.BoxGeometry(22, 14, 0.6), wallMat)
    sideWallR.position.set(10.6, 5.2, -0.6)
    sideWallR.rotation.y = -1.12
    sideWallR.receiveShadow = true
    scene.add(sideWallR)

    // ceiling light strips over the back wall
    const stripMat = new THREE.MeshStandardMaterial({
      color: 0xfff4e4,
      emissive: 0xffe9cf,
      emissiveIntensity: 2.4,
      roughness: 0.4,
    })
    for (let i = -3; i <= 3; i++) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.07, 0.1), stripMat)
      strip.position.set(i * 3.24, 4.55, -7.05)
      scene.add(strip)
    }
    // thin red datum line across the wall
    const datum = new THREE.Mesh(
      new THREE.BoxGeometry(22, 0.035, 0.06),
      new THREE.MeshBasicMaterial({ color: 0xe10600, transparent: true, opacity: 0.7 }),
    )
    datum.position.set(0, 2.5, -7.06)
    scene.add(datum)

    /* ---------------- lighting rig ---------------- */
    const key = new THREE.SpotLight(0xfff1df, 1400, 34, 0.62, 0.7, 1.7)
    key.position.set(4.6, 8.2, 5.6)
    key.target.position.set(0, 0.4, 0)
    key.castShadow = true
    key.shadow.mapSize.set(1024, 1024)
    key.shadow.bias = -0.0004
    key.shadow.radius = 4
    scene.add(key, key.target)

    const rim = new THREE.DirectionalLight(0xff3d2e, 1.4)
    rim.position.set(-6, 3.4, -5)
    scene.add(rim)

    const fill = new THREE.DirectionalLight(0x9db9ff, 0.85)
    fill.position.set(-5.5, 4.5, 6)
    scene.add(fill)

    const hemi = new THREE.HemisphereLight(0xdce6ff, 0x0a0b0d, 0.35)
    scene.add(hemi)

    /* ---------------- car ---------------- */
    const turntable = new THREE.Group()
    scene.add(turntable)
    let currentVisual: CarVisual | null = null
    let targetRot = 0.62
    let rot = 0.62
    let zoom = 1
    let dragging = false
    let lastX = 0
    let lastY = 0
    let lastInteract = -10

    const clock = new THREE.Clock()
    const setCar = (id: string, pId: string, c?: CarCustomization) => {
      if (currentVisual) turntable.remove(currentVisual.root)
      const visual = createCarVisual(getPlayerConfig(id, pId, c), 4, { detail: 'full' })
      visual.root.position.y = 0.02
      visual.updateCluster(0, 900, 1)
      turntable.add(visual.root)
      currentVisual = visual
    }
    apiRef.current = { setCar }
    rotateRef.current = {
      set: (r: number) => {
        targetRot = r
      },
    }
    setCar(carIdRef.current, paintIdRef.current, customRef.current)

    /* ---------------- interaction ---------------- */
    const onDown = (e: PointerEvent) => {
      dragging = true
      lastX = e.clientX
      lastY = e.clientY
      lastInteract = clock.elapsedTime
      try {
        canvas.setPointerCapture(e.pointerId)
      } catch {
        /* noop */
      }
    }
    const onMove = (e: PointerEvent) => {
      if (!dragging) return
      const dx = e.clientX - lastX
      lastX = e.clientX
      lastY = e.clientY
      targetRot -= dx * 0.0085
      lastInteract = clock.elapsedTime
      void lastY
    }
    const onUp = (e: PointerEvent) => {
      dragging = false
      try {
        canvas.releasePointerCapture(e.pointerId)
      } catch {
        /* noop */
      }
    }
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      zoom = Math.min(1.35, Math.max(0.62, zoom + e.deltaY * 0.0006))
      lastInteract = clock.elapsedTime
    }
    canvas.addEventListener('pointerdown', onDown)
    canvas.addEventListener('pointermove', onMove)
    canvas.addEventListener('pointerup', onUp)
    canvas.addEventListener('pointercancel', onUp)
    canvas.addEventListener('wheel', onWheel, { passive: false })

    /* ---------------- sizing ---------------- */
    let fitDist = 8.9
    const tanHalfFov = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)
    const resize = () => {
      const w = wrap.clientWidth
      const h = wrap.clientHeight
      if (w < 2 || h < 2) return
      renderer.setSize(w, h, false)
      camera.aspect = w / h
      camera.updateProjectionMatrix()
      // When the viewer is a shallow band above stacked panels, frame the car inside that band.
      const band = h < window.innerHeight * 0.7
      fitDist = band ? THREE.MathUtils.clamp(3.0 / (tanHalfFov * Math.max(0.3, camera.aspect)), 4.6, 16) : 8.9
    }
    const ro = new ResizeObserver(resize)
    ro.observe(wrap)
    resize()

    /* ---------------- loop ---------------- */
    let raf = 0
    const tick = () => {
      raf = requestAnimationFrame(tick)
      const dt = Math.min(0.05, clock.getDelta())
      const t = clock.elapsedTime
      if (!dragging && t - lastInteract > 2.4) targetRot += dt * 0.16
      rot += (targetRot - rot) * (1 - Math.exp(-dt * 6))
      turntable.rotation.y = rot
      if (interiorRef.current && currentVisual) {
        // Driver-eye interior inspection: sit where the driver sits and look down the bonnet.
        turntable.updateMatrixWorld(true)
        const eye = currentVisual.lean.localToWorld(currentVisual.cockpitEye.clone())
        const fwd = new THREE.Vector3(0, 0.05, 1).transformDirection(currentVisual.root.matrixWorld)
        camera.position.copy(eye)
        camera.lookAt(eye.clone().add(fwd))
        camera.fov = 62
      } else {
        const dist = fitDist * zoom
        const ang = 0.72 + Math.sin(t * 0.07) * 0.045
        camera.position.set(Math.sin(ang) * dist, 2.12 + Math.sin(t * 0.1) * 0.05, Math.cos(ang) * dist)
        camera.lookAt(0, 0.66, 0)
        camera.fov = 34
      }
      camera.updateProjectionMatrix()
      renderer.render(scene, camera)
    }
    raf = requestAnimationFrame(tick)

    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
      canvas.removeEventListener('pointerdown', onDown)
      canvas.removeEventListener('pointermove', onMove)
      canvas.removeEventListener('pointerup', onUp)
      canvas.removeEventListener('pointercancel', onUp)
      canvas.removeEventListener('wheel', onWheel)
      apiRef.current = null
      rotateRef.current = null
      renderer.dispose()
    }
  }, [])

  useEffect(() => {
    interiorRef.current = interiorView
  }, [interiorView])

  useEffect(() => {
    carIdRef.current = carId
    paintIdRef.current = paintId
    customRef.current = custom
    apiRef.current?.setCar(carId, paintId, custom)
    rotateRef.current?.set(0.62)
    // customKey captures the custom object's contents
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [carId, paintId, customKey])

  return (
    <div ref={wrapRef} className={`garage-viewer ${className}`}>
      <canvas ref={canvasRef} className="garage-viewer__canvas" aria-label="Rotatable 3D vehicle preview" />
    </div>
  )
}
