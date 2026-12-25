import { useEffect, useState } from 'react'
import { pc } from './music'

const storageKey = 'pianogami.practice.v1'

function today() {
  const now = new Date()
  return (Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) - Date.UTC(2026, 11, 20)) / 86400000
}

function readDay() {
  const day = today()
  let step = 0
  try {
    const record = JSON.parse(localStorage.getItem(storageKey) ?? 'null')
    if (record?.day === day && Number.isInteger(record.step) && record.step >= 0 && record.step <= 4)
      step = record.step
  } catch {
    /* Sandboxed previews can keep a session in memory. */
  }
  return { day, step }
}

export function useDaily() {
  const [record, setRecord] = useState(readDay)
  useEffect(() => {
    function checkDay() {
      if (record.day !== today()) setRecord(readDay())
    }
    const timer = setInterval(checkDay, 60000)
    window.addEventListener('focus', checkDay)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', checkDay)
    }
  }, [record.day])
  function finish(step: number) {
    if (record.day !== today()) {
      setRecord(readDay())
      return
    }
    const next = { day: record.day, step: Math.max(record.step, step) }
    setRecord(next)
    try {
      localStorage.setItem(storageKey, JSON.stringify(next))
    } catch {
      /* Offline or private browsing. */
    }
  }
  return { home: pc(record.day * 7), step: record.step, finish }
}
