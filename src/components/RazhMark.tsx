/**
 * The RAZH mark at icon size: the slanted R in the current text color with its
 * spectrum trail. The favicon's inner seam is under a pixel at this size, so it
 * is left out.
 */
export function RazhMark({ className }: { className?: string }) {
  return (
    <svg viewBox="8 6 52 52" aria-hidden className={className}>
      <g transform="translate(32 33) skewX(-8) translate(-32 -32)">
        <path d="M34.64 16.79L70.63 8.11L34.07 13.94Z" fill="oklch(0.62 0.2 27)" />
        <path d="M35.02 18.70L67.73 10.93L34.55 16.34Z" fill="oklch(0.54 0.22 302)" />
        <path d="M35.40 20.61L64.83 13.76L35.03 18.75Z" fill="oklch(0.82 0.16 92)" />
        <path d="M35.79 22.57L61.93 16.58L35.50 21.10Z" fill="oklch(0.66 0.17 152)" />
        <path
          fill="currentColor"
          fillRule="evenodd"
          d="M13 9H34.6C43.4 9 49.2 13.5 49.2 20.6C49.2 26.9 44.9 31 38.2 31.6L51.4 53H45.4L29.4 33.2H21.5V53H13ZM21.5 17V23.4H32.6C36.4 23.4 38.6 22.2 38.6 20.2C38.6 18.2 36.4 17 32.6 17Z"
        />
      </g>
    </svg>
  )
}
