import { useEffect, useRef, useState } from 'preact/hooks'
import { showToast } from '@forge-dev/ui'
import { errorText } from '../config/api.js'
import { loadVoiceStatus, transcribe, voiceStatus } from '../config/voice.js'

export type DictationPhase = 'idle' | 'opening' | 'recording' | 'transcribing'

// records from the microphone until stopped and hands the local Whisper transcript to onText;
// shared by the field and terminal microphones and the spoken start
export function useDictation(onText: (text: string) => void) {
  const [phase, setPhaseState] = useState<DictationPhase>('idle')
  const [seconds, setSeconds] = useState(0)
  const [setupOpen, setSetupOpen] = useState(false)
  const recorder = useRef<MediaRecorder | null>(null)
  const cancelled = useRef(false)
  // a stop asked for while the microphone is still opening
  const pendingStop = useRef(false)
  // key handlers read the phase between renders
  const phaseRef = useRef<DictationPhase>(phase)
  // the text lands in what the field holds when transcription ends, not when recording began
  const onTextRef = useRef(onText)
  onTextRef.current = onText
  const setPhase = (next: DictationPhase) => { phaseRef.current = next; setPhaseState(next) }

  useEffect(() => { if (!voiceStatus.value) void loadVoiceStatus() }, [])

  useEffect(() => {
    if (phase !== 'recording') return
    setSeconds(0)
    const timer = setInterval(() => setSeconds(s => s + 1), 1000)
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); stop(true) } }
    window.addEventListener('keydown', onKey, true)
    return () => { clearInterval(timer); window.removeEventListener('keydown', onKey, true) }
  }, [phase])

  // a closed tab must not keep the microphone open
  useEffect(() => () => stop(true), [])

  const openRecorder = async (): Promise<MediaRecorder | null> => {
    const status = voiceStatus.value ?? await loadVoiceStatus()
    if (!status?.ready) { setSetupOpen(true); return null }
    if (!navigator.mediaDevices?.getUserMedia) { showToast('This page cannot use the microphone (it needs localhost or HTTPS)', 'error'); return null }
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    } catch (err) {
      showToast(`Microphone refused: ${errorText(err)}`, 'error')
      return null
    }
    const chunks: Blob[] = []
    const rec = new MediaRecorder(stream)
    rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data) }
    rec.onstop = async () => {
      stream.getTracks().forEach(t => t.stop())
      recorder.current = null
      if (cancelled.current || !chunks.length) return setPhase('idle')
      setPhase('transcribing')
      try {
        const text = await transcribe(new Blob(chunks, { type: rec.mimeType }))
        if (text) onTextRef.current(text)
        else showToast('Nothing was heard', 'info')
      } catch (err) {
        showToast(errorText(err), 'error')
      } finally {
        setPhase('idle')
      }
    }
    return rec
  }

  const start = async () => {
    if (phaseRef.current !== 'idle') return
    setPhase('opening')
    cancelled.current = false
    pendingStop.current = false
    const rec = await openRecorder()
    if (!rec) return setPhase('idle')
    recorder.current = rec
    rec.start()
    setPhase('recording')
    if (pendingStop.current) rec.stop()
  }
  // key handlers registered once call the latest start
  const startRef = useRef(start)
  startRef.current = start

  function stop(cancel = false) {
    cancelled.current = cancel
    if (phaseRef.current === 'opening') pendingStop.current = true
    else if (recorder.current?.state === 'recording') recorder.current.stop()
  }

  return { phase, phaseRef, seconds, setupOpen, closeSetup: () => setSetupOpen(false), start: () => startRef.current(), stop }
}

// right Option alone held this long is push-to-talk; a shorter tap toggles
export const HOLD_MS = 200

// the dialog on top takes the shortcut from everything outside it
export const behindModal = (el: HTMLElement | null) => {
  const modal = [...document.querySelectorAll('[aria-modal="true"]')].pop()
  return !!modal && !modal.contains(el)
}

// with several microphones on screen the key belongs to the one you are writing beside, else to the first
export const takesKey = (el: HTMLElement | null): boolean => {
  const shown = [...document.querySelectorAll<HTMLElement>('[data-dictates]')].filter(x => !behindModal(x) && x.getClientRects().length > 0)
  const beside = shown.find(x => x.closest('.o-comp, .o-termbox, .o-voiced, .relative')?.contains(document.activeElement))
  return (beside ?? shown[0]) === el
}

interface HoldKeyOptions {
  // whether this listener owns the key press (e.g. only with Shift held)
  accepts: (e: KeyboardEvent) => boolean
  phaseRef: { current: DictationPhase }
  start: () => void
  stop: () => void
  element?: () => HTMLElement | null
}

// right Option: hold to talk, tap to toggle; with another key (⌥2 = @) it stays a modifier
export function useRightOption(enabled: boolean, opts: HoldKeyOptions) {
  const optsRef = useRef(opts)
  optsRef.current = opts
  useEffect(() => {
    if (!enabled) return
    let down = false
    let chord = false
    let holding = false
    let wasOn = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const release = () => { clearTimeout(timer); down = false }
    const onDown = (e: KeyboardEvent) => {
      const o = optsRef.current
      if (e.code !== 'AltRight') { if (down && e.key !== 'Shift') { chord = true; clearTimeout(timer) } return }
      if (e.repeat || down || !o.accepts(e) || behindModal(o.element?.() ?? null)) return
      down = true; chord = false; holding = false
      wasOn = o.phaseRef.current === 'opening' || o.phaseRef.current === 'recording'
      if (o.phaseRef.current === 'idle') timer = setTimeout(() => { holding = true; optsRef.current.start() }, HOLD_MS)
    }
    const onUp = (e: KeyboardEvent) => {
      if (e.code !== 'AltRight' || !down) return
      release()
      if (chord && !holding) return
      if (holding || wasOn) optsRef.current.stop()
      else optsRef.current.start()
    }
    const onBlur = () => { if (down && holding) optsRef.current.stop(); release() }
    const listening = new AbortController()
    const options = { capture: true, signal: listening.signal }
    window.addEventListener('keydown', onDown, options)
    window.addEventListener('keyup', onUp, options)
    window.addEventListener('blur', onBlur, options)
    return () => { release(); listening.abort() }
  }, [enabled])
}
