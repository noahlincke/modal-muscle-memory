// The folded corner and diagonal strokes echo the three paper birds.
const strokes = {
  practice:
    'M3 5.5Q3 4 4.5 4H16l5 5v9.5q0 1.5-1.5 1.5h-15Q3 20 3 18.5ZM16 4v5h5M8 5v8M8 13v6M13 5v8M13 13v6M17 11v8',
  explore:
    'M12 2.5a9.5 9.5 0 1 0 0 19 9.5 9.5 0 0 0 0-19M17.5 6.5l-3.6 7.4-7.4 3.6 3.6-7.4Z M10.1 10.1l3.8 3.8',
  improv: 'M2 12h1.5M6 8v8M10 3v18M14 7v10M18 5v14M22 10v4',
  guided: 'M12 3a9 9 0 1 1-9 9M3 12l9-9 7.5 14ZM12 3v16M2 5h6M5 2v6',
  shapes: 'M3 7l9-4 9 9-5 9-11-4Zm0 0 13 14L12 3M5 17l16-5',
  blank: 'M3 5h18M3 10h18M3 15h18M3 20h18',
  audio: 'M2 10v5h4l5 4V5L6 10ZM15 9a4.5 4.5 0 0 1 0 6M18 6a8.5 8.5 0 0 1 0 12',
  mute: 'M2 10v5h4l5 4V5L6 10ZM15 9l6 6M21 9l-6 6',
  midi: 'M3 5h18v14H3zM7.5 6v12M12 6v12M16.5 6v12M6.5 6v6h2V6M15.5 6v6h2V6',
  mic: 'M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0ZM5 11a7 7 0 0 0 14 0M12 18v4',
  touch:
    'M9 11V5a1.65 1.65 0 0 1 3.3 0v7-4a1.7 1.7 0 0 1 3.4 0v4-2a1.65 1.65 0 0 1 3.3 0v2a1.45 1.45 0 0 1 2.9 0v2q0 7-6 7h-3q-3 0-5-3l-4-5q-1.6-3 1.8-2.6L9 13v-2M5 7Q4 2 9 1',
  palette:
    'M12 2.5a9.5 9.5 0 1 0 0 19q3-.1 1.7-3.4-1.2-3.1 2-3.1h2q4-.1 3.8-4.2Q20.8 3 12 2.5ZM7 9h.25M12 6.8h.25M17 9h.25M6.8 14h.25',
  library: 'M3 4h8q1 0 1 2 0-2 2-2h7v15h-7q-1 0-2 1-1-1-2-1H3ZM12 6v14',
  drum: 'M3 10c0-4 18-4 18 0s-18 4-18 0ZM3 10v7c0 4 18 4 18 0v-7M5 18l3-5 4 7 4-7 3 5M7 10l9-8m-2 8 7-6',
  mix: 'M4 6h6M14 6h6M4 12h11M19 12h1M4 18h2m4 0h10M10 6a2 2 0 1 1 4 0 2 2 0 1 1-4 0M15 12a2 2 0 1 1 4 0 2 2 0 1 1-4 0M6 18a2 2 0 1 1 4 0 2 2 0 1 1-4 0',
  share: 'M12 15V2m-5 5 5-5 5 5M7 10H4v11h16V10h-3',
  erase: 'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7',
  play: 'M6 4l13 8L6 20Z',
  stop: 'M6 6h12v12H6Z',
  down: 'M6 9l6 6 6-6',
}
export function Glyph({ name }: { name: keyof typeof strokes }) {
  const solid = ['play', 'stop'].includes(name)
  return (
    <svg
      aria-hidden="true"
      className="pg-glyph"
      viewBox="0 0 24 24"
      width="22"
      height="22"
      fill={solid ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {name === 'practice' && <path fill="currentColor" opacity=".24" d="M3 5h13l5 4L3 19Z" />}
      {name === 'shapes' && <path fill="currentColor" opacity=".33" d="M3 7l9-4 4 18Z" />}
      <path d={strokes[name]} />
    </svg>
  )
}
