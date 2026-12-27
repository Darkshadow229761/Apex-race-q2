'use client'

import { useEffect, useState } from 'react'
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, RotateCcw, Wrench, Zap } from 'lucide-react'
import type { RaceGame } from '@/lib/game/RaceGame'

type TouchKey = 'left' | 'right' | 'throttle' | 'brake' | 'handbrake' | 'nitro'

interface TouchControlsProps {
  gameRef: React.RefObject<RaceGame | null>
}

const INITIAL: Record<TouchKey, boolean> = {
  left: false,
  right: false,
  throttle: false,
  brake: false,
  handbrake: false,
  nitro: false,
}

export function TouchControls({ gameRef }: TouchControlsProps) {
  const [down, setDown] = useState<Record<TouchKey, boolean>>(INITIAL)

  useEffect(() => {
    const game = gameRef.current
    return () => {
      if (!game) return
      ;(Object.keys(INITIAL) as TouchKey[]).forEach((k) => game.setTouch(k, false))
    }
  }, [gameRef])

  const press = (key: TouchKey, pressed: boolean) => {
    gameRef.current?.setTouch(key, pressed)
    setDown((prev) => (prev[key] === pressed ? prev : { ...prev, [key]: pressed }))
  }

  const bind = (key: TouchKey) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault()
      try {
        e.currentTarget.setPointerCapture(e.pointerId)
      } catch {
        /* noop */
      }
      press(key, true)
    },
    onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault()
      press(key, false)
    },
    onPointerCancel: () => press(key, false),
    onLostPointerCapture: () => press(key, false),
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  })

  return (
    <div className="touch" aria-label="Touch driving controls">
      <div className="touch__cluster">
        <button
          type="button"
          className={`touch-pad touch-pad--steer${down.left ? ' is-down' : ''}`}
          aria-label="Steer left"
          aria-pressed={down.left}
          {...bind('left')}
        >
          <ArrowLeft aria-hidden="true" strokeWidth={2.2} />
          <span className="sr-only">Steer left</span>
        </button>
        <button
          type="button"
          className={`touch-pad touch-pad--steer${down.right ? ' is-down' : ''}`}
          aria-label="Steer right"
          aria-pressed={down.right}
          {...bind('right')}
        >
          <ArrowRight aria-hidden="true" strokeWidth={2.2} />
          <span className="sr-only">Steer right</span>
        </button>
      </div>

      <div className="touch__pedals">
        <div className="touch__mini-row">
          <button
            type="button"
            className={`touch-mini touch-mini--nitro${down.nitro ? ' is-down' : ''}`}
            aria-label="Nitro boost"
            aria-pressed={down.nitro}
            {...bind('nitro')}
          >
            <Zap aria-hidden="true" size={13} fill="currentColor" />
            Nitro
          </button>
          <button
            type="button"
            className="touch-mini touch-mini--repair"
            aria-label="Repair vehicle"
            onPointerDown={(e) => {
              e.preventDefault()
              gameRef.current?.repairPlayer()
            }}
            onContextMenu={(e) => e.preventDefault()}
          >
            <Wrench aria-hidden="true" size={13} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 5 }} />
            Repair
          </button>
          <button
            type="button"
            className={`touch-mini${down.handbrake ? ' is-down' : ''}`}
            aria-label="Handbrake"
            aria-pressed={down.handbrake}
            {...bind('handbrake')}
          >
            Drift
          </button>
          <button
            type="button"
            className="touch-mini"
            aria-label="Reset car to the track"
            onPointerDown={(e) => {
              e.preventDefault()
              gameRef.current?.resetPlayer()
            }}
            onContextMenu={(e) => e.preventDefault()}
          >
            <RotateCcw aria-hidden="true" size={13} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 5 }} />
            Reset
          </button>
        </div>
        <button
          type="button"
          className={`touch-pad touch-pad--brake${down.brake ? ' is-down' : ''}`}
          aria-label="Brake"
          aria-pressed={down.brake}
          {...bind('brake')}
        >
          <ArrowDown aria-hidden="true" strokeWidth={2.2} />
          <span className="touch-pad__label">Brake</span>
        </button>
        <button
          type="button"
          className={`touch-pad touch-pad--throttle${down.throttle ? ' is-down' : ''}`}
          aria-label="Throttle"
          aria-pressed={down.throttle}
          {...bind('throttle')}
        >
          <ArrowUp aria-hidden="true" strokeWidth={2.4} />
          <span className="touch-pad__label">Gas</span>
        </button>
      </div>
    </div>
  )
}
