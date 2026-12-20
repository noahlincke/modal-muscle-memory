import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { BatteryProvider } from './components/BatteryIndicator'
import { preferPlaybackAudioSession } from './lib/audio/audioSession'

preferPlaybackAudioSession()

if (window.location.protocol === 'practice:') {
  document.documentElement.dataset.native = 'true'
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {window.mmmBattery === undefined ? <App /> : <BatteryProvider><App /></BatteryProvider>}
  </StrictMode>,
)
