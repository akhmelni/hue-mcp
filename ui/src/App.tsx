import { useEffect, useState } from 'react'
import { AccessoriesView } from './components/AccessoriesView'
import { AutomationsView } from './components/AutomationsView'
import { LightPanel } from './components/LightPanel'
import { LightsView } from './components/LightsView'
import { PairingView } from './components/PairingView'
import { ScenesView } from './components/ScenesView'
import { store, useHue } from './store'

type View = 'lights' | 'scenes' | 'automations' | 'accessories'

const NAV: { id: View; label: string }[] = [
  { id: 'lights', label: 'Lights' },
  { id: 'scenes', label: 'Scenes' },
  { id: 'automations', label: 'Automations' },
  { id: 'accessories', label: 'Accessories' }
]

const STREAM_LABEL = { connecting: 'Connecting…', connected: 'Live', disconnected: 'Reconnecting…' }

function Shell() {
  const { loaded, loadError, stream, toasts } = useHue()
  const [view, setView] = useState<View>('lights')
  const [openLight, setOpenLight] = useState<string | null>(null)

  useEffect(() => store.start(), [])

  return (
    <div className="app">
      <nav className="sidebar">
        <div className="brand">hue-mcp</div>
        {NAV.map((n) => (
          <button key={n.id} type="button" className={`nav-item ${view === n.id ? 'is-active' : ''}`} onClick={() => setView(n.id)}>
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
