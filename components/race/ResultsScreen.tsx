'use client'

import { useEffect, useRef } from 'react'
import { ChevronRight, RotateCcw, Wrench } from 'lucide-react'
import { DIFFICULTY_META, formatGap, formatTime } from '@/lib/game/config'
import { TIME_OPTIONS, WEATHER_OPTIONS } from '@/lib/game/catalog'
import type { StandingRow } from '@/lib/game/progress'
import type { RaceResults } from '@/lib/game/types'

interface ResultsScreenProps {
  results: RaceResults
  personalBest: number | null
  isNewPersonalBest: boolean
  careerStandings?: StandingRow[] | null
  careerRoundLabel?: string | null
  careerComplete?: boolean
  hasNextRace: boolean
  nextLabel?: string
  onRestart: () => void
  onNextRace: () => void
  onGarage: () => void
  onMenu: () => void
}

export function ResultsScreen({
  results,
  personalBest,
  isNewPersonalBest,
  careerStandings,
  careerRoundLabel,
  careerComplete,
  hasNextRace,
  nextLabel = 'NEXT RACE',
  onRestart,
  onNextRace,
  onGarage,
  onMenu,
}: ResultsScreenProps) {
  const againRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    againRef.current?.focus()
  }, [])

  const pos = results.playerPosition
  const win = pos === 1
  const podium = pos <= 3
  const headline = win ? 'VICTORY' : podium ? 'PODIUM FINISH' : 'RACE COMPLETE'
  const diff = DIFFICULTY_META[results.difficulty]
  const fastest = results.fastestLap
  const bestLap = results.bestLap
  const laps = results.playerLaps
  const weather = WEATHER_OPTIONS.find((w) => w.id === results.setup.weather)?.label ?? results.setup.weather
  const tod = TIME_OPTIONS.find((t) => t.id === results.setup.timeOfDay)?.label ?? results.setup.timeOfDay

  return (
    <div className="results-overlay" role="presentation">
      <div className="results" role="dialog" aria-modal="true" aria-labelledby="results-title">
        <header className="results__head">
          <div>
            <p className="kicker">
              {results.trackName} · {results.trackLocation} · {results.laps} LAPS
            </p>
            <h2 className={`results__headline${win ? ' is-win' : podium ? ' is-podium' : ''}`} id="results-title">
              <em>P{pos}</em> {headline}
            </h2>
            <p className="results__sub">
              {results.carManufacturer} {results.carName} · {diff.label} AI · {weather} · {tod}
              {careerRoundLabel ? ` · ${careerRoundLabel}` : ''}
            </p>
          </div>
          <div className="results__meta">
            <span className="results__meta-pos tnum">
              P{pos}
              <small>/{results.totalCars}</small>
            </span>
            <span>{pos === 1 ? 'WINNER' : `${formatGap(results.gapToWinner)} OFF THE WIN`}</span>
          </div>
        </header>

        <div className="results__stats">
          <div className="rstat">
            <span className="rstat__k">Total Race Time</span>
            <b className="rstat__v tnum">{formatTime(results.playerTime)}</b>
            <span className="rstat__sub">{pos === 1 ? 'Winning time' : `${formatGap(results.gapToWinner)} behind P1`}</span>
          </div>
          <div className="rstat">
            <span className="rstat__k">Best Lap</span>
            <b className={`rstat__v tnum${isNewPersonalBest ? ' is-gold' : ''}`}>{formatTime(bestLap)}</b>
            <span className="rstat__sub">
              {isNewPersonalBest ? 'NEW PERSONAL BEST' : personalBest != null ? `PB ${formatTime(personalBest)}` : 'Personal best'}
            </span>
          </div>
          <div className="rstat">
            <span className="rstat__k">Fastest Lap Of Race</span>
            <b className={`rstat__v tnum${fastest?.isPlayer ? ' is-gold' : ''}`}>{fastest ? formatTime(fastest.time) : '—'}</b>
            <span className="rstat__sub">{fastest ? `${fastest.driver} · ${fastest.team}${fastest.isPlayer ? ' · YOU' : ''}` : 'No clean lap'}</span>
          </div>
          <div className="rstat">
            <span className="rstat__k">Top Speed</span>
            <b className="rstat__v tnum">
              {results.topSpeed}
              <small>KM/H</small>
            </b>
            <span className="rstat__sub">Your trap speed</span>
          </div>
        </div>

        <div className="results__body">
          <div className="results__left">
            <div className="results__section-head">
              <span>FINAL CLASSIFICATION</span>
              <span className="tnum">{results.rows.length} CARS</span>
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
                      Best Lap
                    </th>
                    <th scope="col" className="num hide-sm">
                      Top Speed
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {results.rows.map((row) => {
                    const isFastest = fastest != null && row.bestLap != null && Math.abs(row.bestLap - fastest.time) < 1e-6
                    return (
                      <tr key={row.id} className={`${row.isPlayer ? 'is-player ' : ''}${row.position <= 3 ? 'is-podium' : ''}`}>
                        <td className="rtable__pos tnum">{row.position}</td>
                        <td>
                          <div className="rtable__driver">
                            <span className="swatch-dot" style={{ backgroundColor: row.color }} aria-hidden="true" />
                            <span className="rtable__name">{row.driver}</span>
                            <span className="rtable__num">#{row.number}</span>
                            <span className="rtable__status hide-sm">{row.status}</span>
                          </div>
                        </td>
                        <td className="rtable__team hide-sm">{row.team}</td>
                        <td className="num">
                          <span className="rtable__time tnum">
                            {row.position === 1 ? formatTime(row.totalTime) : formatGap(row.gap)}
                          </span>
                        </td>
                        <td className={`num rtable__small tnum hide-sm${isFastest ? ' is-fastest' : ''}`}>
                          {row.bestLap != null ? formatTime(row.bestLap) : '—'}
                        </td>
                        <td className="num rtable__small tnum hide-sm">{row.topSpeed} km/h</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="results__side">
            <div className="results__section-head">
              <span>YOUR LAPS</span>
              <span className="tnum">{laps.length}</span>
            </div>
            <div className="laps-table-wrap">
              <table className="laps-table">
                <caption className="sr-only">Lap by lap results</caption>
                <thead>
                  <tr>
                    <th scope="col">Lap</th>
                    <th scope="col" className="num">
                      Time
                    </th>
                    <th scope="col" className="num">
                      Delta
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {laps.map((time, i) => {
                    const isBest = bestLap != null && Math.abs(time - bestLap) < 1e-6
                    const delta = bestLap != null ? time - bestLap : null
                    return (
                      <tr key={i} className={isBest ? 'is-best' : ''}>
                        <td className="tnum">{i + 1}</td>
                        <td className="num tnum">{formatTime(time)}</td>
                        <td className="num tnum">
                          {isBest ? 'BEST' : delta != null ? `+${delta.toFixed(3)}` : '—'}
                        </td>
                      </tr>
                    )
                  })}
                  {laps.length === 0 ? (
                    <tr>
                      <td colSpan={3} className="laps-table__empty">
                        No completed laps
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>

            {careerStandings ? (
              <div className="results__career">
                <div className="results__section-head">
                  <span>CHAMPIONSHIP STANDINGS</span>
                  {careerComplete ? <span className="is-gold">SEASON COMPLETE</span> : null}
                </div>
                <ol className="career-mini">
                  {careerStandings.map((row) => (
                    <li key={row.id} className={row.isPlayer ? 'is-player' : ''}>
                      <span className="tnum">{row.position}</span>
                      <span className="swatch-dot" style={{ backgroundColor: row.color }} aria-hidden="true" />
                      <span className="career-mini__name">{row.driver}</span>
                      <b className="tnum">{row.points}</b>
                    </li>
                  ))}
                </ol>
              </div>
            ) : null}
          </div>
        </div>

        <footer className="results__actions">
          <button type="button" className="btn btn--primary" onClick={onNextRace} ref={againRef} disabled={!hasNextRace}>
            {nextLabel}
            <ChevronRight aria-hidden="true" size={18} />
          </button>
          <button type="button" className="btn btn--ghost" onClick={onRestart}>
            <RotateCcw aria-hidden="true" size={16} />
            RESTART RACE
          </button>
          <button type="button" className="btn btn--ghost" onClick={onGarage}>
            <Wrench aria-hidden="true" size={16} />
            RETURN TO GARAGE
          </button>
          <button type="button" className="btn btn--ghost" onClick={onMenu}>
            MAIN MENU
          </button>
        </footer>
      </div>
    </div>
  )
}
