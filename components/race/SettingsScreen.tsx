'use client'

import { useState } from 'react'
import type { GameSettings } from '@/lib/game/settings'
import { SETTINGS_TABS, SettingsPanel, type SettingsTab } from './SettingsPanel'
import { ScreenHeader } from './ui'

interface SettingsScreenProps {
  settings: GameSettings
  initialTab?: SettingsTab
  onChange: (next: GameSettings) => void
  onBack: () => void
}

export function SettingsScreen({ settings, initialTab = 'graphics', onChange, onBack }: SettingsScreenProps) {
  const [tab, setTab] = useState<SettingsTab>(initialTab)

  return (
    <section className="screen settings" aria-label="Settings">
      <ScreenHeader kicker="SETTINGS · PERSISTED LOCALLY" title="Settings" onBack={onBack} backLabel="Main Menu" />
      <div className="settings-grid">
        <nav className="settings-tabs panel" aria-label="Settings categories">
          {SETTINGS_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              className={`settings-tab${tab === t.id ? ' is-active' : ''}`}
              aria-current={tab === t.id ? 'page' : undefined}
              onClick={() => setTab(t.id)}
            >
              <span>{t.label}</span>
            </button>
          ))}
        </nav>
        <div className="settings-panel panel">
          <div className="panel__head">
            <span>{SETTINGS_TABS.find((t) => t.id === tab)?.label}</span>
            <span className="settings-panel__saved">SAVED AUTOMATICALLY</span>
          </div>
          <SettingsPanel tab={tab} settings={settings} onChange={onChange} />
        </div>
      </div>
    </section>
  )
}
