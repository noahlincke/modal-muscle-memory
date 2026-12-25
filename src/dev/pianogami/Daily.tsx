import { intervalName, label } from './music'
import { Icon } from './Art'

function Paper({ step, bird }: { step: number; bird: string }) {
  const folds = [
    ['M30 3 57 30 30 57 3 30Z', 'M30 3V57L3 30Z', 'M3 30H57L30 57Z'],
    ['M30 4 57 32 30 52 3 32Z', 'M30 4V52L3 32Z', 'M30 52 3 32 30 40 57 32Z'],
    ['M30 2 51 22 30 58 9 22Z', 'M30 2V58L9 22Z', 'M30 58 20 23 30 32 51 22Z'],
    ['M3 43 22 24 49 8 37 41 25 53Z', 'M3 43 22 24 37 41Z', 'M37 41 22 33 11 6 34 20Z'],
  ]
  if (step === 4) return <img alt="" className="pg-origami" src={bird} />
  return (
    <svg className="pg-origami" viewBox="0 0 60 60" aria-hidden="true">
      {folds[step].map((d, i) => (
        <path key={i} d={d} fill={['var(--pg-light)', 'var(--pg-mid)', 'var(--pg-deep)'][i]} />
      ))}
      {step === 0 && <path d="M30 3V57M3 30H57" fill="none" stroke="var(--pg-paper)" strokeDasharray="2 3" />}
    </svg>
  )
}

type Props = {
  step: number
  home: number
  bird: string
  advance: () => void
  waiting: boolean
  playing: boolean
}
export function Daily({ step, home, bird, advance, waiting, playing }: Props) {
  const root = label(home),
    fifth = intervalName(home, 7)
  const prompts = [
    'Hear ' + root + ' → ' + fifth,
    'Build ' + fifth + '7',
    'Play ii–V–I',
    'Fill the gap',
    'Play again',
  ]
  return (
    <div className="pg-daily">
      <Paper key={step} step={step} bird={bird} />
      <div aria-live="polite">
        <b>{step === 4 ? 'Bird complete' : 'Daily fold'}</b>
        <span>
          {root} major · {step} of 4
        </span>
      </div>
      <button onClick={advance} disabled={waiting || playing}>
        {playing ? 'Playing…' : waiting ? 'Find the note' : prompts[step]}
        {!waiting && !playing && <Icon name={step === 4 ? 'again' : 'next'} />}
      </button>
    </div>
  )
}
