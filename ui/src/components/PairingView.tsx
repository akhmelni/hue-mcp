import { useEffect, useState } from 'react'

const RETRY_MS = 2000
const WAIT_LIMIT_MS = 45000

export function PairingView({ onPaired }: { onPaired: () => void }) {
  const [bridges, setBridges] = useState<{ id: string; ip: string }[]>([])
  const [ip, setIp] = useState('')
  const [message, setMessage] = useState('Looking for bridges on your network…')
  const [waiting, setWaiting] = useState(false)

  useEffect(() => {
    window.hue
      .discover()
      .then((found) => {
        setBridges(found)
        if (found[0]) setIp(found[0].ip)
        setMessage(found.length ? '' : 'No bridges found. Enter the IP address manually.')
      })
      .catch((err) => setMessage(err.message))
  }, [])

  // Keep asking the bridge until the link button is pressed or we give up.
  const pair = async (): Promise<void> => {
    setWaiting(true)
    setMessage('Press the round link button on top of the bridge…')
    const deadline = Date.now() + WAIT_LIMIT_MS
    while (Date.now() < deadline) {
      try {
        await window.hue.pair(ip.trim())
        onPaired()
        return
      } catch (err) {
        if (!(err as { linkButton?: boolean }).linkButton) {
          setMessage((err as Error).message)
          setWaiting(false)
          return
        }
      }
      await new Promise((r) => setTimeout(r, RETRY_MS))
    }
    setMessage('Timed out waiting for the link button. Try again.')
    setWaiting(false)
  }

  return (
    <div className="pairing">
      <div className="pairing-card">
        <h1>Connect your Hue Bridge</h1>
        <p className="muted">hue-mcp talks to your bridge directly on your local network.</p>
        {bridges.length > 0 && (
          <div className="bridge-list">
            {bridges.map((b) => (
              <button key={b.id} type="button" className={`bridge-option ${ip === b.ip ? 'is-selected' : ''}`} onClick={() => setIp(b.ip)}>
                <strong>Hue Bridge</strong>
                <span className="muted">
                  {b.ip} · {b.id.slice(-6).toUpperCase()}
                </span>
              </button>
            ))}
          </div>
        )}
        <label className="field">
          <span>Bridge IP address</span>
          <input value={ip} onChange={(e) => setIp(e.target.value)} placeholder="192.168.1.2" disabled={waiting} />
        </label>
        <button type="button" className="primary" disabled={!ip.trim() || waiting} onClick={pair}>
          {waiting ? 'Waiting for link button…' : 'Pair'}
        </button>
        {message && <p className="pairing-message">{message}</p>}
      </div>
    </div>
  )
}
