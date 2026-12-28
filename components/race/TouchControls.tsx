'use client'

import { useEffect, useState } from 'react'
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, RotateCcw } from 'lucide-react'
import type { RaceGame } from '@/lib/game/RaceGame'

type TouchKey = 'left' | 'right' | 'throttle' | 'brake' | 'handbrake'

interface TouchControlsProps {
  gameRef: React.RefObject<RaceGame | null>
}

const INITIAL: Record<TouchKey, boolean> = {
  left: false,
  right: false,
  throttle: false,
  brake: false,
  handbrake: false,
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
      <div className="touch__steer">
        <button
          type="button"
          className={`touch-btn touch-btn--steer${down.left ? ' is-down' : ''}`}
          aria-label="Steer left"
          aria-pressed={down.left}
          {...bind('left')}
        >
          <ArrowLeft aria-hidden="true" strokeWidth={2.2} size={26} />
        </button>
        <button
          type="button"
          className={`touch-btn touch-btn--steer${down.right ? ' is-down' : ''}`}
          aria-label="Steer right"
          aria-pressed={down.right}
          {...bind('right')}
        >
          <ArrowRight aria-hidden="true" strokeWidth={2.2} size={26} />
        </button>
      </div>

      <div className="touch__pedals">
        <div className="touch__utility">
          <button
            type="button"
            className={`touch-chip${down.handbrake ? ' is-down' : ''}`}
            aria-label="Handbrake"
            aria-pressed={down.handbrake}
            {...bind('handbrake')}
          >
            DRIFT
          </button>
          <button
            type="button"
            className="touch-chip"
            aria-label="Reset car to the track"
            onPointerDown={(e) => {
              e.preventDefault()
              gameRef.current?.resetPlayer()
            }}
            onContextMenu={(e) => e.preventDefault()}
          >
            <RotateCcw aria-hidden="true" size={13} />
            RESET
          </button>
        </div>
        <button
          type="button"
          className={`touch-btn touch-btn--brake${down.brake ? ' is-down' : ''}`}
          aria-label="Brake"
          aria-pressed={down.brake}
          {...bind('brake')}
        >
          <ArrowDown aria-hidden="true" strokeWidth={2.2} size={24} />
          <span>BRAKE</span>
        </button>
        <button
          type="button"
          className={`touch-btn touch-btn--throttle${down.throttle ? ' is-down' : ''}`}
          aria-label="Throttle"
          aria-pressed={down.throttle}
          {...bind('throttle')}
        >
          <ArrowUp aria-hidden="true" strokeWidth={2.4} size={26} />
          <span>GAS</span>
        </button>
      </div>
    </div>
  )
}
