import { birds } from './marks'

const icons = {
  notes:
    'M9 17V5l11-2v12 M9 8l11-2 M9 17a3.5 2.6 -18 1 1-7 1.7A3.5 2.6 -18 1 1 9 17 M20 15a3.5 2.6 -18 1 1-7 1.7A3.5 2.6 -18 1 1 20 15',
  chords: 'M12 3 2.5 18.5 19 21 21 8 12 3 19 21 M2.5 18.5 21 8',
  phrases: 'M2 17 8 8 15 14 22 4 M2 11 8 3 15 7 22 3 M2 21 8 16 15 21 22 13',
  recall: 'M4 11A8 8 0 1 1 6 18 M4 5v6h6 M12 8v5l3 2',
  again: 'M5 7h13l-3-3m3 3-3 3M5 7q-3 1-3 5m17 5H6l3 3m-3-3 3-3m10 3q3-1 3-5',
  shuffle: 'M3 6h3c5 0 7 12 12 12h3m-3-3 3 3-3 3M3 18h3c5 0 7-12 12-12h3m-3-3 3 3-3 3',
  fold: 'M2 8h18l-4-4m6 12H4l4 4',
  down: 'm6 9 6 6 6-6',
  next: 'M4 12h16m-6-6 6 6-6 6',
  play: 'M6 3 21 12 6 21Z',
  stop: 'M5 5H19V19H5Z',
  plus: 'M12 5v14M5 12h14',
  check: 'M4 13l5 5L20 6',
  volume: 'M3 9h4l5-4v14l-5-4H3ZM16 9q3 3 0 6M19 6q6 6 0 12',
  back: 'M20 12H4m6-6-6 6 6 6',
}
export function Icon({ name }: { name: keyof typeof icons }) {
  return (
    <svg
      aria-hidden="true"
      className="pg-icon"
      viewBox="0 0 24 24"
      fill={name === 'play' || name === 'stop' ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={icons[name]} />
    </svg>
  )
}

export function Brand({
  bird,
  choose,
  showBirds,
}: {
  bird: number
  choose: (n: number) => void
  showBirds?: () => void
}) {
  const mark = birds[bird]
  return (
    <header className="pg-brand">
      <svg className="pg-hills" viewBox="0 0 760 132" preserveAspectRatio="none" aria-hidden="true">
        <path
          fill="var(--pg-sky)"
          d="M0 58 56 28 136 97 216 71 333 123 407 95 491 113 635 56 692 74 760 33V132H0Z"
        />
        <path
          fill="var(--pg-light)"
          opacity=".38"
          d="M0 24 92 101 184 68 294 123 442 130 547 107 613 77 760 125V132H0Z"
        />
        <path
          fill="var(--pg-tint)"
          d="M0 24 41 100 92 101 0 132M184 68 153 123 294 123 M613 77 548 132 752 130Z"
        />
        <path
          fill="var(--pg-strong)"
          opacity=".32"
          d="M0 79 126 128 208 118 291 132H0M452 132 711 86 760 45V132"
        />
        <path fill="var(--pg-light)" d="M760 45 728 132 584 132Z" />
        <path fill="var(--pg-deep)" opacity=".5" d="M760 98 650 132H760Z M0 100 64 132H0Z" />
        <path fill="var(--pg-paper)" opacity=".8" d="M33 132 157 115 297 128 432 124 566 132Z" />
      </svg>
      <div className="pg-illustration">
        <div className="pg-sun" />
        <svg className="pg-flight" viewBox="0 0 360 238" aria-hidden="true">
          <path
            d="M48 88 31 52 78 63 130 22 214 103 199 198 82 174Z M78 63 214 103 48 88 199 198"
            fill="none"
            stroke="var(--pg-deep)"
            strokeWidth=".65"
            opacity=".22"
            strokeDasharray="3 4"
          />
          <g fill="var(--pg-strong)">
            <path d="m28 98 10 5 4 10-10-5Zm252-74 6 12-8 13-2-14Zm2 142 16-8-3 9-12 7Z" />
            <path opacity=".45" d="m303 138 13-19 7 14Zm-237-92 7-11 6 13Zm168 146 12-4-4 14Z" />
          </g>
        </svg>
        <img
          className="pg-hero"
          key={mark.name}
          src={mark.image}
          alt={'Origami ' + mark.name.toLowerCase() + ' with a piano keyboard folded into its wing'}
        />
      </div>
      <div className="pg-brandcopy">
        <h1>Pianogami</h1>
        <p>A little piano, every day.</p>
        {showBirds ? (
          <button className="preview-collection" onClick={showBirds}>
            Bird collection ↗
          </button>
        ) : (
          <div role="group" aria-label="App icon" className="pg-options">
            {birds.map((b, i) => (
              <button type="button" key={b.name} aria-pressed={bird === i} onClick={() => choose(i)}>
                <span
                  style={{
                    background:
                      'radial-gradient(circle at 50% 45%,' +
                      b.sun +
                      ',#ffe3bb 42%,transparent 43%),linear-gradient(165deg,#fffdf5,' +
                      b.sky +
                      ' 61%,' +
                      b.light +
                      ')',
                  }}
                >
                  <img src={b.image} alt="" />
                </span>
                {b.name}
              </button>
            ))}
          </div>
        )}
      </div>
    </header>
  )
}
