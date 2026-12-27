'use client'

import { useState } from 'react'
import { ChevronRight, Play, Volume2, VolumeX } from 'lucide-react'
import { DIFFICULTY_META, LAP_OPTIONS, type Difficulty } from '@/lib/game/config'
import type { MenuInfo, RaceSetup } from '@/lib/game/types'
import { Brand } from './Brand'

interface MenuScreenProps {
  info: MenuInfo | null
  initialSetup: RaceSetup
  muted: boolean
  isTouch: boolean
  onToggleMute: () => void
  onStart: (setup: RaceSetup) => void
}

const DIFFICULTIES: Difficulty[] = ['rookie', 'pro', 'ace']

export function MenuScreen({ info, initialSetup, muted, isTouch, onToggleMute, onStart }: MenuScreenProps) {
  const [difficulty, setDifficulty] = useState<Difficulty>(initialSetup.difficulty)
  const [laps, setLaps] = useState<number>(initialSetup.laps)

  const grid = info
    ? [...info.drivers.filter((d) => !d.isPlayer), ...info.drivers.filter((d) => d.isPlayer)]
    : []
  const mapPoints = info?.mapPoints ?? []
  const polyline = mapPoints.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(' ')
  const startPoint = mapPoints[0]

  return (
    <section className="menu" aria-label="APEX Racing main menu">
      <div className="menu__shade" aria-hidden="true" />

      <header className="menu__top">
        <Brand />
        <div className="menu__top-right">
          <div className="menu__top-label">
            Vale Circuit · IT-07
            <b>GT Challenge · Round 01</b>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={onToggleMute}
            aria-label={muted ? 'Unmute audio' : 'Mute audio'}
            aria-pressed={muted}
            title={muted ? 'Unmute audio (M)' : 'Mute audio (M)'}
          >
            {muted ? <VolumeX aria-hidden="true" /> : <Volume2 aria-hidden="true" />}
          </button>
        </div>
      </header>

      <div className="menu__scroll">
        <div className="menu__body">
          <div className="menu__left">
            <p className="kicker">GT Challenge · Season 01</p>
            <h1 className="menu__title">
              <span>APEX</span>
              <span>
                <em>//</em>RACING
              </span>
            </h1>
            <p className="menu__lede">
              Seven factory teams. One technical Italian circuit at golden hour.{' '}
              <b>Every apex, every brake release, every tenth counts.</b> Start from the back of the grid and hunt
              down six independent rivals.
            </p>

            <div className="track-strip">
              <svg className="track-map" viewBox="0 0 100 100" role="img" aria-label="Vale Circuit layout">
                <polyline
                  points={polyline}
                  fill="none"
                  stroke="var(--line-strong)"
                  strokeWidth="11"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
                <polyline
                  points={polyline}
                  fill="none"
                  stroke="var(--fg)"
                  strokeWidth="1.7"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
                {startPoint ? (
                  <circle cx={startPoint[0]} cy={startPoint[1]} r="2.4" fill="var(--accent)" stroke="var(--bg)" strokeWidth="1" />
                ) : null}
              </svg>
              <div className="track-meta">
                <span className="track-meta__name">{info?.trackName ?? 'Vale Circuit'}</span>
                <span className="track-meta__sub">{info?.location ?? 'Liguria · Italia'}</span>
              </div>
              <div className="track-stats">
                <div className="track-stat">
                  <span className="track-stat__v tnum">{info ? info.lengthKm.toFixed(2) : '1.07'} km</span>
                  <span className="track-stat__k">Lap length</span>
                </div>
                <div className="track-stat">
                  <span className="track-stat__v tnum">{info?.corners ?? 7}</span>
                  <span className="track-stat__k">Turns</span>
                </div>
                <div className="track-stat">
                  <span className="track-stat__v tnum">{grid.length || 7}</span>
                  <span className="track-stat__k">Car grid</span>
                </div>
              </div>
            </div>

            <div className="setup" role="group" aria-label="Race setup">
              <div className="setup__row">
                <span className="setup__label" id="laps-label">
                  Race laps
                </span>
                <div className="seg" role="radiogroup" aria-labelledby="laps-label">
                  {LAP_OPTIONS.map((n) => (
                    <button
                      key={n}
                      type="button"
                      role="radio"
                      aria-checked={laps === n}
                      className={`seg__btn${laps === n ? ' is-active' : ''}`}
                      onClick={() => setLaps(n)}
                    >
                      {n} Laps
                    </button>
                  ))}
                </div>
                <span className="setup__hint">Rolling grid start · standing launch</span>
              </div>
              <div className="setup__row">
                <span className="setup__label" id="diff-label">
                  Difficulty
                </span>
                <div className="seg" role="radiogroup" aria-labelledby="diff-label">
                  {DIFFICULTIES.map((d) => (
                    <button
                      key={d}
                      type="button"
                      role="radio"
                      aria-checked={difficulty === d}
                      className={`seg__btn${difficulty === d ? ' is-active' : ''}`}
                      onClick={() => setDifficulty(d)}
                    >
                      {DIFFICULTY_META[d].label}
                    </button>
                  ))}
                </div>
                <span className="setup__hint">{DIFFICULTY_META[difficulty].blurb}</span>
              </div>
            </div>

            <div className="menu__actions">
              <button
                type="button"
                className="btn-primary btn-play"
                onClick={() => onStart({ difficulty, laps })}
                aria-label={`Play race — ${laps} laps, ${DIFFICULTY_META[difficulty].label} difficulty`}
              >
                <span className="btn-play__icon" aria-hidden="true">
                  <Play size={20} fill="currentColor" strokeWidth={0} />
                </span>
                <span className="btn-play__text">
                  <span className="btn-play__label">Play</span>
                  <span className="btn-play__meta">
                    {laps} laps · {DIFFICULTY_META[difficulty].label}
                  </span>
                </span>
                <ChevronRight className="btn-play__chev" aria-hidden="true" size={24} strokeWidth={2.6} />
              </button>
              {isTouch ? (
                <div className="menu__keys">
                  <span>Touch steering, throttle and brake appear on the grid</span>
                </div>
              ) : (
                <div className="menu__keys" aria-label="Controls">
                  <span>Drive</span>
                  <kbd className="key">W</kbd>
                  <kbd className="key">A</kbd>
                  <kbd className="key">S</kbd>
                  <kbd className="key">D</kbd>
                  <kbd className="key">Space</kbd>
                  <span>Nitro</span>
                  <kbd className="key">Shift</kbd>
                  <span>Camera</span>
                  <kbd className="key">C</kbd>
                  <span>Repair</span>
                  <kbd className="key">R</kbd>
                </div>
              )}
            </div>
          </div>
        </div>

        {grid.length > 0 ? (
          <div className="menu__grid" aria-label="The grid">
            <div className="grid-strip">
              <span className="grid-strip__label">The Grid</span>
              {grid.map((d) => (
                <div className={`driver-chip${d.isPlayer ? ' is-player' : ''}`} key={d.id} title={`${d.driver} · ${d.team}`}>
                  <span className="driver-chip__col" style={{ backgroundColor: d.color }} aria-hidden="true" />
                  <span className="driver-chip__num">{d.number}</span>
                  <span className="driver-chip__team">{d.team.split(' ')[0]}</span>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    </section>
  )
}
