'use client'

import { Brand } from './Brand'
import { ScreenHeader } from './ui'

const ATTRIBUTIONS: { name: string; note: string }[] = [
  { name: 'Three.js', note: 'WebGL rendering engine · MIT License' },
  { name: 'Next.js', note: 'React application framework · MIT License' },
  { name: 'React', note: 'User interface library · MIT License' },
  { name: 'Tailwind CSS', note: 'Styling system · MIT License' },
  { name: 'Lucide', note: 'Interface icons · ISC License' },
  { name: 'Barlow Condensed & Manrope', note: 'Typography via Google Fonts · SIL Open Font License 1.1' },
  { name: 'Web Audio API', note: 'Procedural engine, tyre, environment and menu audio' },
]

export function CreditsScreen({ onBack }: { onBack: () => void }) {
  return (
    <section className="screen credits" aria-label="Credits">
      <ScreenHeader kicker="CREDITS · PRODUCTION" title="Credits" onBack={onBack} backLabel="Main Menu" />
      <div className="credits-grid">
        <article className="credits-hero panel">
          <Brand />
          <p className="kicker">GT SERIES · SEASON 01</p>
          <h2 className="credits-hero__title">APEX RACING</h2>
          <p className="credits-hero__text">
            A browser-based GT racing simulator: four circuits across the Ligurian hills, fourteen grand touring cars with
            physics-driven performance, six independent AI opponents and fully procedural 3D scenery, audio and interface.
          </p>
          <div className="credits-author">
            <span>CREATED AND DEVELOPED BY</span>
            <strong>Aayushmaan Shah</strong>
          </div>
        </article>

        <article className="credits-list panel">
          <div className="panel__head">
            <span>THIRD-PARTY ATTRIBUTIONS</span>
          </div>
          <ul>
            {ATTRIBUTIONS.map((a) => (
              <li key={a.name}>
                <b>{a.name}</b>
                <span>{a.note}</span>
              </li>
            ))}
          </ul>
          <p className="credits-note">
            All vehicle manufacturers, teams, drivers and circuits in this game are original fictional creations.
          </p>
        </article>
      </div>
    </section>
  )
}
