import { useState, type CSSProperties } from 'react'
import { css, lightRgb, mirekToRgb, rgbToXy, type RGB } from '../color'
import { isReachable, nameOf, store, useHue } from '../store'
import { ColorWheel } from './ColorWheel'
import { Slider, Toggle } from './controls'

const SWATCHES: RGB[] = [
  [255, 59, 48],
  [255, 149, 0],
  [255, 204, 0],
  [52, 199, 89],
  [0, 199, 190],
  [10, 132, 255],
  [94, 92, 230],
  [191, 90, 242],
  [255, 55, 145]
]

// Hue's own white presets, in mirek.
const WHITE_PRESETS = [
  { name: 'Energize', mirek: 156 },
  { name: 'Concentrate', mirek: 233 },
  { name: 'Read', mirek: 346 },
  { name: 'Relax', mirek: 447 }
]

const TIMED_DURATIONS = [5, 10, 15, 30, 60]

const label = (effect: string): string => effect.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase())

type Tab = 'color' | 'white' | 'effects'

export function LightPanel({ lightId, onClose }: { lightId: string; onClose: () => void }) {
  const { resources } = useHue()
  const light = resources.get(lightId)
  const [tab, setTab] = useState<Tab>(light?.color ? 'color' : 'white')
  const [timedMinutes, setTimedMinutes] = useState(15)
  if (!light) return null

  const on = !!light.on?.on
  const rgb = lightRgb(light)
  const ct = light.color_temperature
  const mirekMin = ct?.mirek_schema?.mirek_minimum ?? 153
  const mirekMax = ct?.mirek_schema?.mirek_maximum ?? 500
  const effects: string[] = (light.effects?.effect_values ?? []).filter((e: string) => e !== 'no_effect')
  const activeEffect: string = light.effects?.status ?? 'no_effect'
  const timed: string[] = (light.timed_effects?.effect_values ?? []).filter((e: string) => e !== 'no_effect')
  const activeTimed: string = light.timed_effects?.status ?? 'no_effect'
  const set = (body: Record<string, unknown>): void => store.control('light', light.id, body)
  const tabs: Tab[] = [light.color && 'color', ct && 'white', (effects.length || timed.length) && 'effects'].filter(Boolean) as Tab[]

  return (
    <aside className="panel" style={{ '--light': css(rgb), '--glow': css(rgb, on ? 0.35 : 0) } as CSSProperties}>
      <header className="panel-header">
        <span className="bulb large" data-on={on} />
        <div className="panel-title">
          <h2>{nameOf(light)}</h2>
          <span className="muted">{isReachable(light, resources) ? (on ? `${Math.round(light.dimming?.brightness ?? 100)}%` : 'Off') : 'Unreachable'}</span>
        </div>
        <Toggle on={on} label={on ? 'Turn off' : 'Turn on'} onChange={(v) => set({ on: { on: v } })} />
        <button type="button" className="icon-button" aria-label="Close" onClick={onClose}>
          ×
        </button>
      </header>

      {light.dimming && (
        <div className="panel-section">
          <div className="section-title">Brightness</div>
          <Slider label="Brightness" value={light.dimming.brightness} onChange={(v) => set({ on: { on: true }, dimming: { brightness: v } })} />
        </div>
      )}

      {tabs.length > 1 && (
        <div className="tabs" role="tablist">
          {tabs.map((t) => (
            <button key={t} type="button" role="tab" aria-selected={tab === t} className={tab === t ? 'is-active' : ''} onClick={() => setTab(t)}>
              {label(t)}
            </button>
          ))}
        </div>
      )}

      {tab === 'color' && light.color && (
        <div className="panel-section center">
          <ColorWheel xy={light.color.xy} onChange={(xy) => set({ on: { on: true }, color: { xy } })} />
          <div className="swatches">
            {SWATCHES.map((c) => (
              <button key={c.join()} type="button" className="swatch" aria-label={`Set color ${css(c)}`} style={{ background: css(c) }} onClick={() => set({ on: { on: true }, color: { xy: rgbToXy(c) } })} />
            ))}
          </div>
        </div>
      )}

      {tab === 'white' && ct && (
        <div className="panel-section">
          <div className="section-title">Color temperature</div>
          <Slider
            label="Color temperature"
            min={mirekMin}
            max={mirekMax}
            value={ct.mirek ?? 366}
            track={`linear-gradient(90deg, ${css(mirekToRgb(mirekMin))}, ${css(mirekToRgb((mirekMin + mirekMax) / 2))}, ${css(mirekToRgb(mirekMax))})`}
            onChange={(v) => set({ on: { on: true }, color_temperature: { mirek: v } })}
          />
          <div className="range-labels">
            <span>Cool</span>
            <span>Warm</span>
          </div>
          <div className="preset-grid">
            {WHITE_PRESETS.map((p) => (
              <button key={p.name} type="button" className="preset" onClick={() => set({ on: { on: true }, color_temperature: { mirek: Math.min(mirekMax, Math.max(mirekMin, p.mirek)) } })}>
                <span className="preset-dot" style={{ background: css(mirekToRgb(p.mirek)) }} />
                {p.name}
              </button>
            ))}
          </div>
        </div>
      )}

      {tab === 'effects' && (
        <>
          {effects.length > 0 && (
            <div className="panel-section">
              <div className="section-title">Effects</div>
              <div className="preset-grid">
                {effects.map((e) => (
                  <button key={e} type="button" className={`preset ${activeEffect === e ? 'is-active' : ''}`} onClick={() => set({ on: { on: true }, effects: { effect: activeEffect === e ? 'no_effect' : e } })}>
                    {label(e)}
                  </button>
                ))}
              </div>
              {activeEffect !== 'no_effect' && (
                <button type="button" className="link-button" onClick={() => set({ effects: { effect: 'no_effect' } })}>
                  Stop effect
                </button>
              )}
            </div>
          )}
          {timed.length > 0 && (
            <div className="panel-section">
              <div className="section-title">Gradual {timed.map(label).join(' / ').toLowerCase()}</div>
              <p className="muted small">Slowly fades the light like the sun over the chosen time.</p>
              <div className="inline-controls">
                <select value={timedMinutes} onChange={(e) => setTimedMinutes(Number(e.target.value))}>
                  {TIMED_DURATIONS.map((m) => (
                    <option key={m} value={m}>
                      {m} min
                    </option>
                  ))}
                </select>
                {timed.map((e) => (
                  <button key={e} type="button" className={activeTimed === e ? 'is-active' : ''} onClick={() => set({ timed_effects: { effect: e, duration: timedMinutes * 60000 } })}>
                    Start {e}
                  </button>
                ))}
              </div>
              {activeTimed !== 'no_effect' && (
                <p className="muted small">
                  {label(activeTimed)} in progress.{' '}
                  <button type="button" className="link-button" onClick={() => set({ timed_effects: { effect: 'no_effect' } })}>
                    Cancel
                  </button>
                </p>
              )}
            </div>
          )}
        </>
      )}
    </aside>
  )
}
