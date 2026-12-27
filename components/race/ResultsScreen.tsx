'use client'

import { useEffect, useRef } from 'react'
import { ChevronRight, RotateCcw } from 'lucide-react'
import { DIFFICULTY_META, formatGap, formatTime } from '@/lib/game/config'
import type { RaceResults } from '@/lib/game/types'

interface ResultsScreenProps {
  results: RaceResults
  onRestart: () => void
  onMenu: () => void
}

export function ResultsScreen({ results, onRestart, onMenu }: ResultsScreenProps) {
  const againRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    againRef.current?.focus()
  }, [])

  const pos = results.playerPosition
  const win = pos === 1
  const podium = pos <= 3
  const headline = win ? 'Victory' : podium ? 'Podium' : 'Finish'
  const diff = DIFFICULTY_META[results.difficulty]
  const fastest = results.fastestLap

  return (
    <div className="results-overlay" role="presentation">
      <div className="results" role="dialog" aria-modal="true" aria-labelledby="results-title">
        <div className="results__head">
          <div>
            <p className="kicker kicker--muted">Race complete · Vale Circuit</p>
            <h2 className={`results__headline${win ? ' is-win' : ''}`} id="results-title">
              <em>P{pos}</em> {headline}
            </h2>
          </div>
          <div className="results__meta">
            <b>
              {results.laps} Laps · {diff.label}
            </b>
            <span>GT Challenge · Round 01</span>
          </div>
        </div>

        <div className="results__stats">
          <div className="rstat">
            <div className="rstat__k">Your time</div>
            <div className="rstat__v tnum">{formatTime(results.playerTime)}</div>
            <div className="rstat__sub">{pos === 1 ? 'Winner' : `${formatGap(results.gapToWinner)} off the win`}</div>
          </div>
          <div className="rstat">
            <div className="rstat__k">Your best lap</div>
            <div className={`rstat__v tnum${fastest?.isPlayer ? ' is-gold' : ''}`}>{formatTime(results.bestLap)}</div>
            <div className="rstat__sub">{fastest?.isPlayer ? 'Fastest lap of the race' : 'Personal best'}</div>
          </div>
          <div className="rstat">
            <div className="rstat__k">Fastest lap</div>
            <div className="rstat__v is-gold tnum">{fastest ? formatTime(fastest.time) : '—'}</div>
            <div className="rstat__sub">{fastest ? `${fastest.driver} · ${fastest.team}` : 'No clean lap'}</div>
          </div>
          <div className="rstat">
            <div className="rstat__k">Top speed</div>
            <div className="rstat__v tnum">
              {results.topSpeed} <span style={{ fontSize: '0.55em', letterSpacing: '0.12em' }}>KM/H</span>
            </div>
            <div className="rstat__sub">Your trap speed</div>
          </div>
        </div>

        <div className="results__table-wrap">
          <table className="rtable">
            <caption className="sr-only">Final race classification</caption>
            <thead>
              <tr>
                <th scope="col">Pos</th>
                <th scope="col">Driver</th>
                <th scope="col" className="hide-sm">
                  Team
                </th>
                <th scope="col" className="num">
                  Time / Gap
                </th>
                <th scope="col" className="num hide-sm">
                  Best lap
                </th>
                <th scope="col" className="num hide-sm">
                  Top speed
                </th>
              </tr>
            </thead>
            <tbody>
              {results.rows.map((row) => {
                const isFastestLap = fastest != null && row.bestLap != null && Math.abs(row.bestLap - fastest.time) < 1e-6
                return (
                  <tr
                    key={row.id}
                    className={`${row.isPlayer ? 'is-player ' : ''}${row.position <= 3 ? 'is-podium' : ''}`}
                  >
                    <td className="rtable__pos tnum">{row.position}</td>
                    <td>
                      <div className="rtable__driver">
                        <span className="rtable__chip" style={{ backgroundColor: row.color }} aria-hidden="true" />
                        <span className="rtable__name">{row.driver}</span>
                        <span className="rtable__num">#{row.number}</span>
                      </div>
                    </td>
                    <td className="rtable__team hide-sm">{row.team}</td>
                    <td className="num">
                      <span className="rtable__time tnum">
                        {row.position === 1 ? formatTime(row.totalTime) : formatGap(row.gap)}
                      </span>
                    </td>
                    <td className={`num rtable__small tnum hide-sm${isFastestLap ? ' is-fastest' : ''}`}>
                      {row.bestLap != null ? formatTime(row.bestLap) : '—'}
                    </td>
                    <td className="num rtable__small tnum hide-sm">{row.topSpeed} km/h</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>

        {fastest ? (
          <div className="results__fastest">
            <span>Fastest lap</span>
            <b>
              {fastest.driver} · {formatTime(fastest.time)}
            </b>
            <span>· {fastest.team}</span>
          </div>
        ) : null}

        <div className="results__actions">
          <button type="button" className="btn-primary" onClick={onRestart} ref={againRef}>
            <RotateCcw aria-hidden="true" size={20} strokeWidth={2.4} />
            Race Again
            <ChevronRight aria-hidden="true" size={22} strokeWidth={2.4} />
          </button>
          <button type="button" className="btn-ghost" onClick={onMenu}>
            Main Menu
          </button>
          <span className="results__note">
            Setup · {diff.label} · {results.laps} laps
          </span>
        </div>
      </div>
    </div>
  )
}
