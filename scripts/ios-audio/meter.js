// Test-only WKWebView meter. Measure PCM before the speaker and mute the test
// destination without changing the user's volume. Ignore one-frame iOS unlocks.
(() => {
  const stats = { keys: 0, samples: 0, signals: 0, oscillators: 0, selection: 0, errors: 0 }
  const meters = []
  const connect = AudioNode.prototype.connect
  const start = AudioBufferSourceNode.prototype.start
  const oscillate = OscillatorNode.prototype.start
  AudioBufferSourceNode.prototype.start = function (...args) {
    if (this.buffer?.duration > 0.1) stats.samples++
    return start.apply(this, args)
  }
  OscillatorNode.prototype.start = function (...args) {
    if (stats.keys) stats.oscillators++
    return oscillate.apply(this, args)
  }
  AudioNode.prototype.connect = function (node, ...args) {
    if (node !== this.context.destination || !this.context.createAnalyser) {
      return connect.call(this, node, ...args)
    }
    const meter = this.context.createAnalyser()
    const silent = this.context.createGain()
    silent.gain.value = 0
    meters.push({ meter, data: new Float32Array(meter.fftSize) })
    connect.call(meter, silent)
    connect.call(silent, node)
    connect.call(this, meter, ...args)
    return node
  }

  function chord() {
    const white = [...document.querySelectorAll('.piano-key.white')]
    const releases = [0, 2, 4, 6, 8].map((index) => {
      const rect = white[index].getBoundingClientRect()
      const clientX = rect.x + rect.width / 2
      const clientY = rect.y + rect.height * 0.8
      const target = document.elementFromPoint(clientX, clientY)
      const init = { pointerId: index + 800, pointerType: 'touch', clientX, clientY, bubbles: true, cancelable: true }
      target.dispatchEvent(new PointerEvent('pointerdown', init))
      return () => target.dispatchEvent(new PointerEvent('pointerup', init))
    })
    setTimeout(() => {
      stats.held = document.querySelectorAll('.piano-key.is-sounding').length
      releases.forEach((release) => release())
    }, 400)
    setTimeout(() => { stats.stuck = document.querySelectorAll('.piano-key.is-sounding').length }, 850)
  }

  let measuring = false
  addEventListener('pointerdown', (event) => {
    if (!event.target.closest('.piano-stage')) return
    stats.keys++
    measuring = true
  }, true)
  addEventListener('pointerup', (event) => {
    if (event.isTrusted && stats.keys === 4) setTimeout(chord, 1200)
  }, true)
  addEventListener('error', () => stats.errors++)
  addEventListener('unhandledrejection', () => stats.errors++)
  addEventListener('selectionchange', () => { stats.selection = Math.max(stats.selection, String(getSelection()).length) })
  addEventListener('DOMContentLoaded', () => {
    const tag = document.createElement('div')
    tag.style = 'position:fixed;top:32%;left:4px;max-width:90vw;background:white;color:black;z-index:99;pointer-events:none'
    document.body.append(tag)
    setInterval(() => {
      if (measuring && meters.some(({ meter, data }) => {
        meter.getFloatTimeDomainData(data)
        return data.some(x => Math.abs(x) > 0.00004)
      })) {
        stats.signals++
        measuring = false
      }
      const message = 'Meter ' + JSON.stringify(stats)
      if (tag.textContent !== message) tag.textContent = message
    }, 25)
  })
})()
