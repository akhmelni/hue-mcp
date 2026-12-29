import { useEffect, useRef, useState } from 'react'
import { css, hsvToRgb, rgbToHsv, rgbToXy, xyToRgb, type XY } from '../color'

/** Hue/saturation disc. Brightness is controlled separately, so the disc is drawn at full value. */
export function ColorWheel({ xy, onChange, size = 240 }: { xy: XY; onChange: (xy: XY) => void; size?: number }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [dragPoint, setDragPoint] = useState<{ h: number; s: number } | null>(null)
  const radius = size / 2

  useEffect(() => {
    const el = canvas.current
    if (!el) return
    const scale = window.devicePixelRatio || 1
    const px = Math.round(size * scale)
    el.width = el.height = px
    const ctx = el.getContext('2d')!
    const image = ctx.createImageData(px, px)
    const r = px / 2
    for (let y = 0; y < px; y++) {
      for (let x = 0; x < px; x++) {
        const dx = x - r
        const dy = y - r
        const dist = Math.hypot(dx, dy)
        if (dist > r) continue
        const [cr, cg, cb] = hsvToRgb(((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360, dist / r, 1)
        const i = (y * px + x) * 4
        image.data[i] = cr
        image.data[i + 1] = cg
        image.data[i + 2] = cb
        // soften the outer edge
        image.data[i + 3] = Math.round(255 * Math.min(1, r - dist))
      }
    }
    ctx.putImageData(image, 0, 0)
  }, [size])

  const [h, s] = dragPoint ? [dragPoint.h, dragPoint.s] : rgbToHsv(xyToRgb(xy))
  const markerX = radius + Math.cos((h * Math.PI) / 180) * s * radius
  const markerY = radius + Math.sin((h * Math.PI) / 180) * s * radius

  const pick = (e: React.PointerEvent): void => {
    const rect = e.currentTarget.getBoundingClientRect()
    const dx = e.clientX - rect.left - radius
    const dy = e.clientY - rect.top - radius
    const point = { h: ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360, s: Math.min(1, Math.hypot(dx, dy) / radius) }
    setDragPoint(point)
    onChange(rgbToXy(hsvToRgb(point.h, point.s, 1)))
  }

  return (
    <div
      className="color-wheel"
      style={{ width: size, height: size }}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        pick(e)
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) pick(e)
      }}
      onPointerUp={() => setDragPoint(null)}
    >
      <canvas ref={canvas} style={{ width: size, height: size }} />
      <span className="color-wheel-marker" style={{ left: markerX, top: markerY, background: css(hsvToRgb(h, s, 1)) }} />
    </div>
  )
}
