import { useState, type CSSProperties, type ReactNode } from 'react'

const stop = (e: { stopPropagation(): void }): void => e.stopPropagation()

export function Toggle({ on, onChange, label, disabled }: { on: boolean; onChange: (on: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      className={`toggle ${on ? 'is-on' : ''}`}
      onClick={(e) => {
        stop(e)
        onChange(!on)
      }}
    >
      <span className="toggle-knob" />
    </button>
  )
}

interface SliderProps {
  value: number
  min?: number
  max?: number
  step?: number
  label: string
  /** CSS background for the track; defaults to the accent fill. */
  track?: string
  disabled?: boolean
  onChange: (value: number) => void
}

/**
 * Range input that holds its own value while being dragged, so state echoed back
 * from the bridge mid-drag can't yank the thumb around.
 */
export function Slider({ value, min = 1, max = 100, step = 1, label, track, disabled, onChange }: SliderProps) {
  const [dragging, setDragging] = useState<number | null>(null)
  const shown = dragging ?? value
  const pct = ((shown - min) / (max - min)) * 100
  const style = { '--pct': `${pct}%`, ...(track ? { '--track': track } : {}) } as CSSProperties
  return (
    <input
      type="range"
      className={`slider ${track ? 'has-track' : ''}`}
      aria-label={label}
      min={min}
      max={max}
      step={step}
      value={shown}
      disabled={disabled}
      style={style}
      onClick={stop}
      onPointerDown={(e) => {
        stop(e)
        setDragging(value)
      }}
      onPointerUp={() => setDragging(null)}
      onBlur={() => setDragging(null)}
      onChange={(e) => {
        const v = Number(e.target.value)
        if (dragging !== null) setDragging(v)
        onChange(v)
      }}
    />
  )
}

export function Modal({ title, onClose, children, footer }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div className="modal" role="dialog" aria-label={title} onMouseDown={stop}>
        <header className="modal-header">
          <h2>{title}</h2>
          <button type="button" className="icon-button" aria-label="Close" onClick={onClose}>
            ×
          </button>
        </header>
        <div className="modal-body">{children}</div>
        {footer && <footer className="modal-footer">{footer}</footer>}
      </div>
    </div>
  )
}
