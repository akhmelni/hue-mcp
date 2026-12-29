import { useEffect, useState } from 'react'
import { AccessoriesView } from './components/AccessoriesView'
import { AutomationsView } from './components/AutomationsView'
import { LightPanel } from './components/LightPanel'
import { LightsView } from './components/LightsView'
import { PairingView } from './components/PairingView'
import { ScenesView } from './components/ScenesView'
import { store, useHue } from './store'

type View = 'lights' | 'scenes' | 'automations' | 'accessories'

/** Each icon is the path data for a 24px outline. */
const NAV: { id: View; label: string; icon: string }[] = [
  { id: 'lights', label: 'Lights', icon: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.7.7 1 1.5 1 2.5h6c0-1 .3-1.8 1-2.5A6 6 0 0 0 12 3Z' },
  { id: 'scenes', label: 'Scenes', icon: 'M4 5h16v14H4zM4 16l5-5 4 4 2-2 5 5M15.5 9h.01' },
  { id: 'automations', label: 'Automations', icon: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM12 7v5l3 2' },
  { id: 'accessories', label: 'Accessories', icon: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6ZM12 3v3' }
]

const STREAM_LABEL = { connecting: 'Connecting…', connected: 'Live', disconnected: 'Reconnecting…' }

function Shell() {
  const { loaded, loadError, stream, toasts } = useHue()
  const [view, setView] = useState<View>('lights')
  const [openLight, setOpenLight] = useState<string | null>(null)

  useEffect(() => store.start(), [])

  return (
    <div className={`app ${openLight && view === 'lights' ? 'has-panel' : ''}`}>
      <nav className="sidebar">
        <div className="brand">
          <img src="/icon.svg" alt="" />
          hue-mcp
        </div>
        {NAV.map((n) => (
          <button key={n.id} type="button" className={`nav-item ${view === n.id ? 'is-active' : ''}`} onClick={() => setView(n.id)}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d={n.icon} />
            </svg>
            {n.label}
          </button>
        ))}
        <div className="sidebar-footer">
          <span className={`status-dot ${stream}`} />
          {STREAM_LABEL[stream]}
        </div>
      </nav>

      <main className="main">
        {loadError && !loaded ? (
          <div className="center-message">
            <h2>Can't reach the bridge</h2>
            <p className="muted">{loadError}</p>
            <button type="button" className="primary" onClick={() => store.load()}>
              Try again
            </button>
          </div>
        ) : !loaded ? (
          <div className="center-message muted">Loading…</div>
        ) : view === 'lights' ? (
          <LightsView onOpenLight={setOpenLight} />
        ) : view === 'scenes' ? (
          <ScenesView />
        ) : view === 'accessories' ? (
          <AccessoriesView />
        ) : (
          <AutomationsView />
        )}
      </main>

      {openLight && view === 'lights' && <LightPanel lightId={openLight} onClose={() => setOpenLight(null)} />}

      <div className="toasts" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className="toast">
            {t.message}
          </div>
        ))}
      </div>
    </div>
  )
}

export default function App() {
  const [paired, setPaired] = useState<boolean | null>(null)

  useEffect(() => {
    window.hue
      .status()
      .then((s) => setPaired(s.paired))
      .catch(() => setPaired(false))
  }, [])

  if (paired === null) return null
  if (!paired) return <PairingView onPaired={() => setPaired(true)} />
  return <Shell />
}
