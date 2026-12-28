'use client'

import { Check, ChevronRight, Lock, Play, RotateCcw, Trophy } from 'lucide-react'
import { DIFFICULTY_META } from '@/lib/game/config'
import { TIME_OPTIONS, WEATHER_OPTIONS, getTrack } from '@/lib/game/catalog'
import { CAREER_ROUNDS, careerStandings, type CareerState } from '@/lib/game/progress'
import { ScreenHeader } from './ui'

interface CareerScreenProps {
  career: CareerState
  onStartRound: (index: number) => void
  onBack: () => void
  onReset: () => void
}

export function CareerScreen({ career, onStartRound, onBack, onReset }: CareerScreenProps) {
  const standings = careerStandings(career)
  const player = standings.find((s) => s.isPlayer)
  const nextRound = CAREER_ROUNDS[career.currentRound] && !career.completed.includes(career.currentRound) ? career.currentRound : null
  const seasonDone = career.completed.length >= CAREER_ROUNDS.length
  const leaderPoints = standings[0]?.points ?? 0

  return (
    <section className="screen career" aria-label="Career championship">
      <ScreenHeader kicker="CAREER · GT SERIES SEASON 01" title="Championship" onBack={onBack} backLabel="Main Menu">
        <span className="career-progress tnum">
          {career.completed.length} / {CAREER_ROUNDS.length} ROUNDS
        </span>
      </ScreenHeader>

      <div className="career-grid">
        <div className="career-rounds">
          {CAREER_ROUNDS.map((round, i) => {
            const done = career.completed.includes(i)
            const isNext = nextRound === i
            const lockedRound = !done && !isNext
            const track = getTrack(round.trackId)
            const weather = WEATHER_OPTIONS.find((w) => w.id === round.weather)?.label ?? round.weather
            const tod = TIME_OPTIONS.find((t) => t.id === round.timeOfDay)?.label ?? round.timeOfDay
            return (
              <article key={round.id} className={`round-card panel${isNext ? ' is-next' : ''}${done ? ' is-done' : ''}`}>
                <div className="round-card__head">
                  <div>
                    <p className="kicker">{round.name}</p>
                    <h2>{track.name}</h2>
                  </div>
                  <span className={`round-status${done ? ' is-done' : isNext ? ' is-next' : ''}`}>
                    {done ? (
                      <>
                        <Check aria-hidden="true" size={13} /> COMPLETED
                      </>
                    ) : isNext ? (
                      <>
                        <Play aria-hidden="true" size={12} fill="currentColor" /> UP NEXT
                      </>
                    ) : (
                      <>
                        <Lock aria-hidden="true" size={12} /> LOCKED
                      </>
                    )}
                  </span>
                </div>
                <p className="round-card__brief">{round.brief}</p>
                <div className="round-card__meta tnum">
                  <span>{round.laps} LAPS</span>
                  <span>{DIFFICULTY_META[round.difficulty].label} AI</span>
                  <span>{weather}</span>
                  <span>{tod}</span>
                  <span>{round.carClass}</span>
                </div>
                <div className="round-card__foot">
                  <span>{round.venue} · {track.location}</span>
                  <button
                    type="button"
                    className={`btn btn--sm ${isNext ? 'btn--primary' : 'btn--ghost'}`}
                    disabled={lockedRound || done}
                    onClick={() => onStartRound(i)}
                  >
                    {lockedRound ? 'LOCKED' : done ? 'COMPLETED' : 'ENTER ROUND'}
                    {isNext ? <ChevronRight aria-hidden="true" size={15} /> : null}
                  </button>
                </div>
              </article>
            )
          })}
        </div>

        <aside className="career-side">
          <div className="career-summary panel">
            <div className="panel__head">
              <span>SEASON SUMMARY</span>
              <Trophy aria-hidden="true" size={15} />
            </div>
            <div className="career-summary__grid">
              <div>
                <span>CHAMPIONSHIP POSITION</span>
                <b className="tnum">P{player?.position ?? 7}</b>
              </div>
              <div>
                <span>POINTS</span>
                <b className="tnum">{player?.points ?? 0}</b>
              </div>
              <div>
                <span>BEST FINISH</span>
                <b className="tnum">{career.bestFinish != null ? `P${career.bestFinish}` : '—'}</b>
              </div>
              <div>
                <span>ROUNDS WON</span>
                <b className="tnum">{career.roundsWon}</b>
              </div>
            </div>
            {seasonDone ? (
              <p className="career-champion">
                SEASON COMPLETE · {standings[0]?.isPlayer ? 'YOU ARE THE CHAMPION' : `${standings[0]?.driver} TAKES THE TITLE`}
              </p>
            ) : null}
          </div>

          <div className="career-standings panel">
            <div className="panel__head">
              <span>DRIVERS STANDINGS</span>
              <span className="tnum">{leaderPoints} PTS LEAD</span>
            </div>
            <table className="standings">
              <caption className="sr-only">Championship standings</caption>
              <thead>
                <tr>
                  <th scope="col">Pos</th>
                  <th scope="col">Driver</th>
                  <th scope="col">Team</th>
                  <th scope="col" className="num">
                    Pts
                  </th>
                </tr>
              </thead>
              <tbody>
                {standings.map((row) => (
                  <tr key={row.id} className={row.isPlayer ? 'is-player' : ''}>
                    <td className="tnum">{row.position}</td>
                    <td>
                      <div className="standings__driver">
                        <span className="swatch-dot" style={{ backgroundColor: row.color }} aria-hidden="true" />
                        {row.driver}
                        <small>#{row.number}</small>
                      </div>
                    </td>
                    <td className="standings__team">{row.team}</td>
                    <td className="num tnum">{row.points}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <button
            type="button"
            className="btn btn--ghost btn--sm career-reset"
            onClick={() => {
              if (window.confirm('Reset the championship? All season points will be cleared.')) onReset()
            }}
          >
            <RotateCcw aria-hidden="true" size={14} />
            Reset Season
          </button>
        </aside>
      </div>
    </section>
  )
}
