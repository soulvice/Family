import { useState, useRef, useEffect } from 'react'
import { cn } from '@/lib/utils'
import { Popover, PopoverTrigger, PopoverPopup } from '@/components/ui/popover'

// ─── Colour math ──────────────────────────────────────────────────────────────

function hexToHsv(hex: string): [number, number, number] {
  const r = parseInt(hex.slice(1, 3), 16) / 255
  const g = parseInt(hex.slice(3, 5), 16) / 255
  const b = parseInt(hex.slice(5, 7), 16) / 255
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min
  let h = 0
  if (d !== 0) {
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6
    else if (max === g) h = ((b - r) / d + 2) / 6
    else h = ((r - g) / d + 4) / 6
  }
  return [Math.round(h * 360), max === 0 ? 0 : d / max, max]
}

function hsvToHex(h: number, s: number, v: number): string {
  const f = (n: number) => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)) }
  const x = (n: number) => Math.round(f(n) * 255).toString(16).padStart(2, '0')
  return `#${x(5)}${x(3)}${x(1)}`
}

function isValidHex(s: string): s is string {
  return /^#[0-9a-fA-F]{6}$/.test(s)
}

// ─── Presets ──────────────────────────────────────────────────────────────────

export const COLOR_SWATCHES = [
  '#ef4444', // red
  '#f97316', // orange
  '#f59e0b', // amber
  '#84cc16', // lime
  '#22c55e', // green
  '#14b8a6', // teal
  '#06b6d4', // cyan
  '#3b82f6', // blue
  '#6366f1', // indigo
  '#a855f7', // purple
  '#ec4899', // pink
  '#f43f5e', // rose
]

// ─── Full HSV picker panel ────────────────────────────────────────────────────

export function ColorPickerPanel({
  color,
  onChange,
  className,
}: {
  color: string
  onChange: (hex: string) => void
  className?: string
}) {
  const safe = isValidHex(color) ? color : '#6366f1'
  const [hsv, setHsv] = useState<[number, number, number]>(() => hexToHsv(safe))
  const [hexInput, setHexInput] = useState(safe)
  const svRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (isValidHex(color) && color !== hsvToHex(...hsv)) {
      setHsv(hexToHsv(color))
      setHexInput(color)
    }
  }, [color])

  const [h, s, v] = hsv

  function pickSV(e: React.PointerEvent) {
    const rect = svRef.current!.getBoundingClientRect()
    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width))
    const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height))
    const next: [number, number, number] = [h, nx, 1 - ny]
    setHsv(next)
    const hex = hsvToHex(...next)
    setHexInput(hex)
    onChange(hex)
  }

  return (
    <div className={cn('mt-2 rounded-lg border bg-muted/40 p-3', className)}>
      {/* SV grid */}
      <div
        ref={svRef}
        className="relative h-28 w-full cursor-crosshair select-none overflow-hidden rounded-md"
        onPointerDown={(e) => { svRef.current!.setPointerCapture(e.pointerId); pickSV(e) }}
        onPointerMove={(e) => { if (e.buttons) pickSV(e) }}
      >
        <div className="absolute inset-0" style={{ background: `hsl(${h}, 100%, 50%)` }} />
        <div className="absolute inset-0" style={{ background: 'linear-gradient(to right, white, transparent)' }} />
        <div className="absolute inset-0" style={{ background: 'linear-gradient(to bottom, transparent, black)' }} />
        <div
          className="pointer-events-none absolute size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white"
          style={{
            left: `${s * 100}%`,
            top: `${(1 - v) * 100}%`,
            boxShadow: '0 0 0 1px rgba(0,0,0,0.4)',
          }}
        />
      </div>

      {/* Hue slider */}
      <input
        type="range"
        min={0}
        max={360}
        value={h}
        className="mt-2 w-full"
        style={{
          appearance: 'none',
          height: 10,
          borderRadius: 5,
          outline: 'none',
          cursor: 'pointer',
          background: 'linear-gradient(to right, #f00 0%, #ff0 17%, #0f0 33%, #0ff 50%, #00f 67%, #f0f 83%, #f00 100%)',
        }}
        onChange={(e) => {
          const nh = Number(e.target.value)
          const next: [number, number, number] = [nh, s, v]
          setHsv(next)
          const hex = hsvToHex(...next)
          setHexInput(hex)
          onChange(hex)
        }}
      />

      {/* Hex input row */}
      <div className="mt-2 flex items-center gap-2">
        <div
          className="size-6 flex-shrink-0 rounded border"
          style={{ background: hsvToHex(h, s, v) }}
        />
        <input
          type="text"
          value={hexInput}
          spellCheck={false}
          onChange={(e) => {
            const val = e.target.value
            setHexInput(val)
            if (isValidHex(val)) { onChange(val); setHsv(hexToHsv(val)) }
          }}
          className="w-24 rounded border bg-background px-2 py-1 font-mono text-xs focus:outline-none focus:ring-2 focus:ring-ring"
          placeholder="#hex"
        />
        <span className="ml-auto font-mono text-xs text-muted-foreground">
          {hsvToHex(h, s, v).toUpperCase()}
        </span>
      </div>
    </div>
  )
}

// ─── Popover picker (inline swatches + custom button that opens popover) ─────
//
// Swatches render inline as circles (same UX as before).
// Only the custom "+" swatch opens a popover with the full HSV picker.

export function ColorPickerPopover({
  value,
  onChange,
  nullable = false,
  nullLabel = 'Default color',
}: {
  value: string | null
  onChange: (hex: string | null) => void
  nullable?: boolean
  nullLabel?: string
}) {
  const isCustom = value != null && !COLOR_SWATCHES.includes(value)

  return (
    <div className="flex flex-col gap-2">
      {nullable && (
        <div className="flex items-center justify-between">
          {value != null ? (
            <button
              type="button"
              onClick={() => onChange(null)}
              className="text-xs text-muted-foreground transition-colors hover:text-foreground"
            >
              Reset to {nullLabel.toLowerCase()}
            </button>
          ) : (
            <span className="text-xs text-muted-foreground">Using {nullLabel.toLowerCase()}</span>
          )}
        </div>
      )}

      <div className="flex flex-wrap gap-1.5 items-center">
        {COLOR_SWATCHES.map((hex) => (
          <button
            key={hex}
            type="button"
            title={hex}
            onClick={() => onChange(hex)}
            className="size-[22px] flex-shrink-0 rounded-full transition-transform hover:scale-110"
            style={{
              background: hex,
              border: value === hex ? '2px solid var(--color-foreground)' : '2px solid transparent',
              outline: value === hex ? `2px solid ${hex}` : 'none',
              outlineOffset: 1,
            }}
          />
        ))}

        {/* Custom swatch — opens a popover with the full HSV picker */}
        <Popover>
          <PopoverTrigger
            render={
              <button
                type="button"
                title={isCustom ? value! : 'Custom color'}
                className="flex size-[22px] flex-shrink-0 items-center justify-center rounded-full text-sm leading-none transition-transform hover:scale-110"
                style={{
                  background: isCustom ? value! : 'var(--color-muted)',
                  border: isCustom
                    ? '2px solid var(--color-muted-foreground)'
                    : '2px dashed var(--color-muted-foreground)',
                  color: 'var(--color-muted-foreground)',
                }}
              />
            }
          >
            {!isCustom && <span style={{ marginTop: -1 }}>+</span>}
          </PopoverTrigger>
          <PopoverPopup align="start" className="w-64 p-0! overflow-hidden">
            <ColorPickerPanel
              color={isCustom ? value! : '#6366f1'}
              onChange={(hex) => onChange(hex)}
              className="m-0 rounded-none border-none bg-transparent"
            />
          </PopoverPopup>
        </Popover>
      </div>
    </div>
  )
}

// ─── Inline picker (swatches + optional custom panel) ────────────────────────

interface ColorPickerProps {
  value: string | null  // null = use calendar default
  onChange: (hex: string | null) => void
  label?: string
}

export function ColorPicker({ value, onChange, label = 'Color' }: ColorPickerProps) {
  const [showCustom, setShowCustom] = useState(() =>
    value != null && !COLOR_SWATCHES.includes(value)
  )

  const isCustom = value != null && !COLOR_SWATCHES.includes(value)

  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <span className="text-sm font-medium">{label}</span>
        {value != null ? (
          <button
            type="button"
            onClick={() => { onChange(null); setShowCustom(false) }}
            className="text-xs text-muted-foreground hover:text-foreground transition-colors"
          >
            Reset to calendar color
          </button>
        ) : (
          <span className="text-xs text-muted-foreground">Using calendar color</span>
        )}
      </div>

      <div className="flex flex-wrap gap-1.5 items-center">
        {COLOR_SWATCHES.map((hex) => (
          <button
            key={hex}
            type="button"
            title={hex}
            onClick={() => { onChange(value === hex ? null : hex); setShowCustom(false) }}
            className={cn(
              'size-[22px] flex-shrink-0 rounded-full transition-transform hover:scale-110',
            )}
            style={{
              background: hex,
              border: value === hex ? '2px solid var(--color-foreground)' : '2px solid transparent',
              outline: value === hex ? `2px solid ${hex}` : 'none',
              outlineOffset: 1,
            }}
          />
        ))}

        {/* Custom colour toggle */}
        <button
          type="button"
          title={isCustom ? value! : 'Custom colour'}
          onClick={() => setShowCustom((p) => !p)}
          className={cn(
            'size-[22px] flex-shrink-0 rounded-full transition-transform hover:scale-110 flex items-center justify-center text-sm leading-none',
          )}
          style={{
            background: isCustom ? value! : 'var(--color-muted)',
            border: showCustom
              ? '2px solid var(--color-foreground)'
              : isCustom
              ? '2px solid var(--color-muted-foreground)'
              : '2px dashed var(--color-muted-foreground)',
            outline: isCustom && showCustom ? `2px solid ${value}` : 'none',
            outlineOffset: 1,
            color: 'var(--color-muted-foreground)',
          }}
        >
          {!isCustom && <span style={{ marginTop: -1 }}>+</span>}
        </button>
      </div>

      {showCustom && (
        <ColorPickerPanel
          color={isCustom ? value! : '#6366f1'}
          onChange={(hex) => onChange(hex)}
        />
      )}
    </div>
  )
}
