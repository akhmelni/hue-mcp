import type { CSSProperties } from 'react'
import { css, lightRgb } from '../color'
import { sceneColors } from '../scenes'
import { byType, groupedLightOf, isReachable, lightsIn, nameOf, scenesFor, store, useHue } from '../store'
import type { Resource } from '../types'
import { Slider, Toggle } from './controls'

type Resources = Map<string, Resource>

function SceneChips({ groupId, resources }: { groupId: string; resources: Resources }) {
  const scenes = scenesFor(groupId, resources)
  const smart = scenesFor(groupId, resources, 'smart_scene')
  if (!scenes.length && !smart.length) return null
  return (
    <div className="scene-row">
      {smart.map((s) => {
        const active = s.state === 'active'
        return (
          <button
            key={s.id}
            type="button"
            className={`scene-chip smart ${active ? 'is-active' : ''}`}
            title="Smart scene: changes with the time of day"
            onClick={() => store.send('PUT', 'smart_scene', s.id, { recall: { action: active ? 'deactivate' : 'activate' } })}
          >
            <span className="scene-dot smart-dot" />
            {nameOf(s)}
          </button>
        )
      })}
      {scenes.map((s) => {
        const colors = sceneColors(s)
        const dot = colors.length ? `linear-gradient(135deg, ${colors.map((c) => css(c)).join(', ')}${colors.length === 1 ? `, ${css(colors[0])}` : ''})` : undefined
        const active = s.status?.active && s.status.active !== 'inactive'
        return (
          <button
            key={s.id}
            type="button"
            className={`scene-chip ${active ? 'is-active' : ''}`}
            onClick={() => store.send('PUT', 'scene', s.id, { recall: { action: 'active' } })}
          >
            <span className="scene-dot" style={{ background: dot }} />
            {nameOf(s)}
          </button>
        )
      })}
    </div>
  )
}

function LightCard({ light, resources, onOpen }: { light: Resource; resources: Resources; onOpen: () => void }) {
  const on = light.on?.on
  const brightness = light.dimming?.brightness ?? 100
  const rgb = lightRgb(light)
  const reachable = isReachable(light, resources)
  const effect = light.effects?.status && light.effects.status !== 'no_effect' ? light.effects.status : null
  const style = { '--light': css(rgb), '--glow': css(rgb, on ? 0.12 + (0.3 * brightness) / 100 : 0) } as CSSProperties
  return (
    <div
      className={`light-card ${on ? 'is-on' : ''} ${reachable ? '' : 'is-unreachable'}`}
      style={style}
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(e) => e.key === 'Enter' && onOpen()}
    >
      <div className="light-card-top">
        <span className="bulb" />
        <Toggle on={!!on} label={`Turn ${nameOf(light)} ${on ? 'off' : 'on'}`} onChange={(v) => store.control('light', light.id, { on: { on: v } })} />
      </div>
      <div className="light-name">{nameOf(light)}</div>
      <div className="light-meta">
        {!reachable ? 'Unreachable' : on ? `${Math.round(brightness)}%${effect ? ` · ${effect}` : ''}` : 'Off'}
      </div>
      {light.dimming && (
        <Slider
          label={`${nameOf(light)} brightness`}
          value={brightness}
          disabled={!reachable}
          onChange={(v) => store.control('light', light.id, { on: { on: true }, dimming: { brightness: v } })}
        />
      )}
    </div>
  )
}

function GroupSection({ group, resources, onOpenLight, showLights }: { group: Resource; resources: Resources; onOpenLight: (id: string) => void; showLights: boolean }) {
  const lights = lightsIn(group, resources)
  const grouped = groupedLightOf(group, resources)
  const onCount = lights.filter((l) => l.on?.on).length
  const anyOn = grouped?.on?.on ?? onCount > 0
  return (
    <section className={`group ${anyOn ? '' : 'is-off'}`}>
      <div className="group-header">
        <div>
          <h2>{nameOf(group)}</h2>
          <span className="muted">
            {lights.length === 0 ? 'No lights' : onCount === 0 ? 'All off' : `${onCount} of ${lights.length} on`}
            {!showLights && lights.length > 0 && ` · ${lights.map(nameOf).join(', ')}`}
          </span>
        </div>
        {grouped && (
          <div className="group-controls">
            {grouped.dimming && (
              <Slider
                label={`${nameOf(group)} brightness`}
                value={grouped.dimming.brightness}
                onChange={(v) => store.control('grouped_light', grouped.id, { on: { on: true }, dimming: { brightness: v } })}
              />
            )}
            <Toggle on={!!anyOn} label={`Turn ${nameOf(group)} ${anyOn ? 'off' : 'on'}`} onChange={(v) => store.control('grouped_light', grouped.id, { on: { on: v } })} />
          </div>
        )}
      </div>
      <SceneChips groupId={group.id} resources={resources} />
      {showLights && lights.length > 0 && (
        <div className="light-grid">
          {lights.map((l) => (
            <LightCard key={l.id} light={l} resources={resources} onOpen={() => onOpenLight(l.id)} />
          ))}
        </div>
      )}
    </section>
  )
}

export function LightsView({ onOpenLight }: { onOpenLight: (id: string) => void }) {
  const { resources } = useHue()
  const home = byType(resources, 'bridge_home')[0]
  const homeGroup = home && groupedLightOf(home, resources)
  const rooms = byType(resources, 'room')
  const zones = byType(resources, 'zone')
  const lights = byType(resources, 'light')
  const onCount = lights.filter((l) => l.on?.on).length

  return (
    <div className="view">
      <header className="view-header">
        <div>
          <h1>Lights</h1>
          <span className="muted">{onCount === 0 ? 'Everything is off' : `${onCount} of ${lights.length} on`}</span>
        </div>
        {homeGroup && (
          <div className="header-actions">
            <button type="button" onClick={() => store.control('grouped_light', homeGroup.id, { on: { on: true } })}>
              All on
            </button>
            <button type="button" onClick={() => store.control('grouped_light', homeGroup.id, { on: { on: false } })}>
              All off
            </button>
          </div>
        )}
      </header>
      {rooms.map((room) => (
        <GroupSection key={room.id} group={room} resources={resources} onOpenLight={onOpenLight} showLights />
      ))}
      {zones.length > 0 && <h3 className="section-label">Zones</h3>}
      {zones.map((zone) => (
        <GroupSection key={zone.id} group={zone} resources={resources} onOpenLight={onOpenLight} showLights={false} />
      ))}
    </div>
  )
}
