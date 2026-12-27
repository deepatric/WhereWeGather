/**
 * AMap's non-WebGL renderer serves image tiles with the road labels baked in.
 * Keep the quiet overview on that renderer too. This display-only filter
 * favours muted blues and greens and flattens neutral lettering and warm roads.
 * It never runs on the route, marker, controls or attribution layers.
 */
export function RasterPalette() {
  return (
    <svg width="0" height="0" className="absolute pointer-events-none" aria-hidden="true">
      <defs>
        <filter id="wwg-quiet" x="0%" y="0%" width="100%" height="100%" colorInterpolationFilters="sRGB">
          <feColorMatrix
            values="
            -1 0 1 0 0
            -1 1 0 0 0
             0 1 -1 0 0
             0 0 0 1 0"
          />
          <feComponentTransfer>
            <feFuncR type="table" tableValues="0 0 0 0 0 .25 .9 1 1 .65 .1 0 0 0 0 0 0 0 0 0 0" />
            <feFuncG type="table" tableValues="0 0 1 1 1 .65 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0" />
            <feFuncB type="table" tableValues="0 0 0 .25 .75 1 1 .75 .1 0 0 0 0 0 0 0 0 0 0 0 0" />
          </feComponentTransfer>
          <feColorMatrix
            values="
            1 1 0 0 -1
            0 1 1 0 -1
            0 0 0 0 0
            0 0 0 1 0"
          />
          <feGaussianBlur stdDeviation="0.85" edgeMode="duplicate" />
          <feColorMatrix
            values="
            -.445 -.215 0 0 .940
            -.162 -.052 0 0 .940
            -.110 -.125 0 0 .958
             0 0 0 0 1"
          />
        </filter>
      </defs>
    </svg>
  )
}
