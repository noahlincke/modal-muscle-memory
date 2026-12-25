import { Glyph } from './Glyph'
import { type RefObject } from 'react'
import { birds } from '../dev/pianogami/marks'
import { SkinPicker } from './SkinPicker'
import type { useBirds } from '../lib/useBirds'
import { BatteryIndicator } from './BatteryIndicator'
export type Room = 'practice' | 'explore' | 'improv'
type Props = {
  modal: RefObject<HTMLDialogElement | null>
  room: Room
  skins: ReturnType<typeof useBirds>
  go: (room: Room) => void
  input: string
  openDisplay: () => void
  openSound: () => void
  openInput: () => void
}
export function PianogamiBar({ modal, room, skins, go, input, openInput, openDisplay, openSound }: Props) {
  const bird = birds[skins.bird]
  return (
    <>
      <header className="pg-bar">
        <svg className="paper-horizon" aria-hidden="true" viewBox="0 0 760 90" preserveAspectRatio="none">
          <path fill="var(--pg-light)" d="M0 32 82 58 137 24 302 90H0ZM509 90l102-43 49 23 62-48 38 24v44Z" />
          <path
            fill="var(--pg-strong)"
            d="M0 32 109 90H0ZM137 24l-19 66h93ZM554 90l57-43 75 43ZM722 22l-19 68h57Z"
          />
          <path fill="var(--pg-sun)" d="M0 65l82-7 36 32ZM760 46l-57 44h57Z" />
        </svg>
        <button
          type="button"
          className="pg-logo"
          aria-label="Bird collection"
          onClick={() => modal.current?.showModal()}
        >
          <img src={bird.image} alt="" />
          <span>Pianogami</span>
        </button>
        <nav aria-label="Pianogami">
          {(['practice', 'explore', 'improv'] as const).map((r) => (
            <button
              key={r}
              aria-label={r[0].toUpperCase() + r.slice(1)}
              title={r[0].toUpperCase() + r.slice(1)}
              aria-pressed={r === room}
              onClick={() => go(r)}
            >
              <Glyph name={r} />
              <span>{r[0].toUpperCase() + r.slice(1)}</span>
            </button>
          ))}
        </nav>
        <div className="pg-input">
          <BatteryIndicator />
          {room === 'practice' ? (
            <>
              <button
                className="pg-daily-link"
                onClick={() => {
                  go('explore')
                  requestAnimationFrame(() =>
                    document.querySelector('.pg-daily')?.scrollIntoView?.({ block: 'center' }),
                  )
                }}
              >
                Daily fold ↗
              </button>
              <button aria-label="Colors and display" title="Colors and display" onClick={openDisplay}>
                <Glyph name="palette" />
              </button>
            </>
          ) : (
            <>
              <button aria-label="Change input" title={input} onClick={openInput}>
                <Glyph name={input === 'Mic' ? 'mic' : input === 'Touch' ? 'touch' : 'midi'} />
                <span>{input}</span>
              </button>
              <button aria-label="Sound settings" title="Sound settings" onClick={openSound}>
                <Glyph name="mix" />
              </button>
            </>
          )}
        </div>
      </header>
      <dialog
        className="bird-dialog"
        ref={modal}
        aria-label="Bird collection"
        onClick={(e) => {
          if (e.target === modal.current) modal.current?.close()
        }}
      >
        <div>
          <h2>Bird collection</h2>
          <button onClick={() => modal.current?.close()}>Done</button>
          <SkinPicker birds={skins} />
        </div>
      </dialog>
    </>
  )
}
