'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { ChevronRight, RotateCcw } from 'lucide-react'
import type { RaceGame } from '@/lib/game/RaceGame'
import type { MenuInfo, RaceEvent as RaceFeedEvent, RacePhase, RaceResults, RaceSetup } from '@/lib/game/types'
import { Brand } from './Brand'
import { Hud } from './Hud'
import { MenuScreen } from './MenuScreen'
import { PauseOverlay, type VolumeState } from './PauseOverlay'
import { ResultsScreen } from './ResultsScreen'
import { TouchControls } from './TouchControls'

const DEFAULT_SETUP: RaceSetup = { difficulty: 'pro', laps: 3 }
const DEFAULT_VOLUMES: VolumeState = { master: 0.6, engine: 0.85, fx: 0.85 }

function LoadingOverlay({ error }: { error: string | null }) {
  return (
    <div className="loading" role="status" aria-live="polite">
      <Brand />
      {error ? (
        <>
          <h1 className="loading__title">
            Engine <em>offline</em>
          </h1>
          <p className="loading__text" style={{ maxWidth: 420, textAlign: 'center', lineHeight: 1.7, letterSpacing: '0.12em' }}>
            {error}
          </p>
          <button type="button" className="btn-primary" onClick={() => window.location.reload()}>
            <RotateCcw aria-hidden="true" size={18} />
            Reload
          </button>
        </>
      ) : (
        <>
          <h1 className="loading__title">
            Preparing <em>the grid</em>
          </h1>
          <div className="loading__bar">
            <span />
          </div>
          <p className="loading__text">Building Vale Circuit · Warming tyres · Syncing telemetry</p>
        </>
      )}
    </div>
  )
}

export function RaceExperience() {
  const wrapRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const gameRef = useRef<RaceGame | null>(null)

  const [phase, setPhase] = useState<RacePhase>('loading')
  const [bootError, setBootError] = useState<string | null>(null)
  const [menuInfo, setMenuInfo] = useState<MenuInfo | null>(null)
  const [events, setEvents] = useState<RaceFeedEvent[]>([])
  const [results, setResults] = useState<RaceResults | null>(null)
  const [paused, setPaused] = useState(false)
  const [muted, setMuted] = useState(false)
  const [isTouch, setIsTouch] = useState(false)
  const [setup, setSetup] = useState<RaceSetup>(DEFAULT_SETUP)
  const [menuSetup, setMenuSetup] = useState<RaceSetup>(DEFAULT_SETUP)
  const [volumes, setVolumes] = useState<VolumeState>(DEFAULT_VOLUMES)

  const pausedRef = useRef(false)
  const mutedRef = useRef(false)
  const setupRef = useRef<RaceSetup>(DEFAULT_SETUP)
  const volumesRef = useRef<VolumeState>(DEFAULT_VOLUMES)
  const timersRef = useRef<number[]>([])
  const phaseRef = useRef<RacePhase>('loading')

  useEffect(() => {
    phaseRef.current = phase
  }, [phase])

  /* ---------------- boot the engine ---------------- */
  useEffect(() => {
    let cancelled = false
    const canvas = canvasRef.current
    const wrap = wrapRef.current
    if (!canvas) return

    void (async () => {
      try {
        const mod = await import('@/lib/game/RaceGame')
        await new Promise<void>((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
        })
        if (cancelled) return
        const game = new mod.RaceGame(canvas, {
          onPhase: (p) => {
            if (cancelled) return
            setPhase(p)
            if (p === 'menu' || p === 'countdown' || p === 'racing' || p === 'finished') {
              pausedRef.current = false
              setPaused(false)
            }
            if (p === 'menu' || p === 'racing' || p === 'countdown') setResults(null)
            if (p === 'countdown') setEvents([])
          },
          onEvent: (ev) => {
            if (cancelled) return
            setEvents((prev) => [...prev.slice(-2), ev])
            const id = window.setTimeout(() => {
              setEvents((prev) => prev.filter((e) => e.id !== ev.id))
            }, 3450)
            timersRef.current.push(id)
          },
          onResults: (res) => {
            if (!cancelled) setResults(res)
          },
          onPause: (p) => {
            pausedRef.current = p
            setPaused(p)
          },
        })
        if (cancelled) {
          game.dispose()
          return
        }
        gameRef.current = game
        ;(window as unknown as { __APEX__?: RaceGame }).__APEX__ = game
        game.setVolumes(volumesRef.current)
        game.setMuted(mutedRef.current)
        setMenuInfo(game.getMenuInfo())
        setPhase('menu')
      } catch (err) {
        console.error('[v0] APEX//RACING failed to initialise', err)
        if (!cancelled) {
          setBootError('WebGL could not be initialised in this browser. Enable hardware acceleration or try a recent desktop or mobile browser.')
        }
      }
    })()

    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect
      if (rect && gameRef.current) gameRef.current.resize(rect.width, rect.height)
    })
    if (wrap) ro.observe(wrap)
    const onResize = () => {
      if (gameRef.current && canvas) gameRef.current.resize(canvas.clientWidth, canvas.clientHeight)
    }
    window.addEventListener('resize', onResize)
    window.addEventListener('orientationchange', onResize)

    return () => {
      cancelled = true
      ro.disconnect()
      window.removeEventListener('resize', onResize)
      window.removeEventListener('orientationchange', onResize)
      timersRef.current.forEach((id) => window.clearTimeout(id))
      timersRef.current = []
      if (gameRef.current) {
        gameRef.current.dispose()
        gameRef.current = null
      }
    }
  }, [])

  /* ---------------- touch capability ---------------- */
  useEffect(() => {
    const mq = window.matchMedia('(pointer: coarse)')
    const update = () => {
      setIsTouch(mq.matches || (navigator.maxTouchPoints > 0 && window.innerWidth < 1100))
    }
    update()
    mq.addEventListener('change', update)
    window.addEventListener('resize', update)
    return () => {
      mq.removeEventListener('change', update)
      window.removeEventListener('resize', update)
    }
  }, [])

  /* ---------------- keyboard shortcuts (pause / mute) ---------------- */
  const syncPause = useCallback((next: boolean) => {
    pausedRef.current = next
    setPaused(next)
    gameRef.current?.setPaused(next)
    if (next) {
      ;(['left', 'right', 'throttle', 'brake', 'handbrake', 'nitro'] as const).forEach((k) => gameRef.current?.setTouch(k, false))
    }
  }, [])

  const toggleMute = useCallback(() => {
    const next = !mutedRef.current
    mutedRef.current = next
    setMuted(next)
    gameRef.current?.setMuted(next)
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
      if (e.code === 'KeyM') {
        e.preventDefault()
        toggleMute()
        return
      }
      const p = phaseRef.current
      if ((e.code === 'Escape' || e.code === 'KeyP') && (p === 'racing' || p === 'countdown')) {
        e.preventDefault()
        syncPause(!pausedRef.current)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [syncPause, toggleMute])

  /* ---------------- handlers ---------------- */
  const handleStart = useCallback((next: RaceSetup) => {
    setupRef.current = next
    setSetup(next)
    setMenuSetup(next)
    setEvents([])
    setResults(null)
    gameRef.current?.startRace(next)
  }, [])

  const handleRestart = useCallback(() => {
    setResults(null)
    setEvents([])
    setPaused(false)
    pausedRef.current = false
    gameRef.current?.restartRace()
  }, [])

  const handleQuit = useCallback(() => {
    setResults(null)
    setEvents([])
    setPaused(false)
    pausedRef.current = false
    setMenuSetup({ ...setupRef.current })
    gameRef.current?.quitToMenu()
  }, [])

  const handleCamera = useCallback(() => {
    gameRef.current?.cycleCamera()
  }, [])

  const handleVolumeChange = useCallback((key: keyof VolumeState, value: number) => {
    setVolumes((prev) => {
      const next = { ...prev, [key]: value }
      volumesRef.current = next
      gameRef.current?.setVolumes(next)
      return next
    })
  }, [])

  const inRace = phase === 'countdown' || phase === 'racing' || phase === 'finished'
  const showTouch = isTouch && (phase === 'countdown' || phase === 'racing') && !paused && !results
  const showPause = paused && (phase === 'countdown' || phase === 'racing')
  void setup

  return (
    <div ref={wrapRef} className={`race-root${isTouch ? ' race-root--touch' : ''}`}>
      <canvas ref={canvasRef} className="race-canvas" aria-label="APEX Racing 3D circuit view" />

      {phase === 'menu' && menuInfo ? (
        <MenuScreen
          info={menuInfo}
          initialSetup={menuSetup}
          muted={muted}
          isTouch={isTouch}
          onToggleMute={toggleMute}
          onStart={handleStart}
        />
      ) : null}

      {inRace && !results && !paused ? (
        <Hud
          gameRef={gameRef}
          phase={phase}
          events={events}
          menuInfo={menuInfo}
          muted={muted}
          isTouch={isTouch}
          onToggleMute={toggleMute}
          onPause={() => syncPause(true)}
          onCamera={handleCamera}
        />
      ) : null}

      {showTouch ? <TouchControls gameRef={gameRef} /> : null}

      {showPause ? (
        <PauseOverlay
          setup={setup}
          volumes={volumes}
          onResume={() => syncPause(false)}
          onRestart={handleRestart}
          onQuit={handleQuit}
          onVolumeChange={handleVolumeChange}
        />
      ) : null}

      {results ? <ResultsScreen results={results} onRestart={handleRestart} onMenu={handleQuit} /> : null}

      {phase === 'loading' ? <LoadingOverlay error={bootError} /> : null}
    </div>
  )
}
