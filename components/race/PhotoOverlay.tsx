'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Camera, Download, RotateCcw, X } from 'lucide-react'
import { getCar, getTrack } from '@/lib/game/catalog'
import type { RaceGame } from '@/lib/game/RaceGame'
import type { RaceSetup } from '@/lib/game/types'

interface PhotoOverlayProps {
  gameRef: React.RefObject<RaceGame | null>
  setup: RaceSetup
  onExit: () => void
}

export function PhotoOverlay({ gameRef, setup, onExit }: PhotoOverlayProps) {
  const [flash, setFlash] = useState(false)
  const [savedAt, setSavedAt] = useState<number | null>(null)
  const dragRef = useRef<{ x: number; y: number } | null>(null)
  const flashTimer = useRef<number | null>(null)
  const savedTimer = useRef<number | null>(null)
  const car = getCar(setup.carId)
  const track = getTrack(setup.trackId)

  useEffect(() => {
    return () => {
      if (flashTimer.current) window.clearTimeout(flashTimer.current)
      if (savedTimer.current) window.clearTimeout(savedTimer.current)
    }
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const game = gameRef.current
      if (!game) return
      const busy = (e.target as HTMLElement | null)?.tagName
      if (busy === 'INPUT' || busy === 'TEXTAREA' || busy === 'SELECT') return
      const step = 0.08
      if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
        e.preventDefault()
        game.orbitPhoto(step, 0)
      } else if (e.code === 'ArrowRight' || e.code === 'KeyD') {
        e.preventDefault()
        game.orbitPhoto(-step, 0)
      } else if (e.code === 'ArrowUp' || e.code === 'KeyW') {
        e.preventDefault()
        game.orbitPhoto(0, step * 0.6)
      } else if (e.code === 'ArrowDown' || e.code === 'KeyS') {
        e.preventDefault()
        game.orbitPhoto(0, -step * 0.6)
      } else if (e.code === 'Equal' || e.code === 'NumpadAdd') {
        game.zoomPhoto(-0.5)
      } else if (e.code === 'Minus' || e.code === 'NumpadSubtract') {
        game.zoomPhoto(0.5)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [gameRef])

  const capture = useCallback(() => {
    const url = gameRef.current?.capturePhoto()
    if (!url) return
    try {
      const a = document.createElement('a')
      a.href = url
      a.download = `apex-photo-${track.id}-${Date.now()}.png`
      document.body.appendChild(a)
      a.click()
      a.remove()
    } catch (err) {
      console.error('[v0] Photo capture failed', err)
    }
    setFlash(true)
    setSavedAt(Date.now())
    if (flashTimer.current) window.clearTimeout(flashTimer.current)
    if (savedTimer.current) window.clearTimeout(savedTimer.current)
    flashTimer.current = window.setTimeout(() => setFlash(false), 180)
    savedTimer.current = window.setTimeout(() => setSavedAt(null), 2600)
  }, [gameRef, track.id])

  const resetCamera = () => {
    const game = gameRef.current
    if (!game) return
    game.setPhotoMode(true)
  }

  return (
    <div className="photo-overlay" role="dialog" aria-modal="true" aria-label="Photo mode">
      <div
        className="photo-stage"
        onPointerDown={(e) => {
          dragRef.current = { x: e.clientX, y: e.clientY }
          try {
            e.currentTarget.setPointerCapture(e.pointerId)
          } catch {
            /* noop */
          }
        }}
        onPointerMove={(e) => {
          if (!dragRef.current) return
          const dx = e.clientX - dragRef.current.x
          const dy = e.clientY - dragRef.current.y
          dragRef.current = { x: e.clientX, y: e.clientY }
          gameRef.current?.orbitPhoto(-dx * 0.005, dy * 0.003)
        }}
        onPointerUp={() => {
          dragRef.current = null
        }}
        onPointerCancel={() => {
          dragRef.current = null
        }}
        onWheel={(e) => {
          gameRef.current?.zoomPhoto(e.deltaY * 0.004)
        }}
      />

      <div className={`photo-flash${flash ? ' is-on' : ''}`} aria-hidden="true" />
      <div className="photo-bar photo-bar--top" aria-hidden="true" />
      <div className="photo-bar photo-bar--bottom" aria-hidden="true" />

      <header className="photo-head">
        <div>
          <p className="kicker">PHOTO MODE · FREE CAMERA</p>
          <h2>
            {car.manufacturer} {car.name} <span>· {track.name}</span>
          </h2>
        </div>
        <button type="button" className="icon-btn" onClick={onExit} aria-label="Exit photo mode" title="Exit photo mode (Esc)">
          <X aria-hidden="true" size={18} />
        </button>
      </header>

      <div className="photo-tools">
        <button type="button" className="btn btn--primary btn--sm" onClick={capture}>
          <Camera aria-hidden="true" size={16} />
          CAPTURE PHOTO
        </button>
        <button type="button" className="btn btn--ghost btn--sm" onClick={resetCamera}>
          <RotateCcw aria-hidden="true" size={15} />
          RESET CAMERA
        </button>
        <button type="button" className="btn btn--ghost btn--sm" onClick={onExit}>
          EXIT
        </button>
        {savedAt ? (
          <span className="photo-saved" role="status">
            <Download aria-hidden="true" size={14} /> PHOTO SAVED
          </span>
        ) : null}
      </div>
      <p className="photo-hint">Drag to orbit · Scroll or +/− to zoom · Arrow keys nudge the camera</p>
    </div>
  )
}
