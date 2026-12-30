import { type FunctionComponent, type JSX } from 'preact'
import { useEffect, useRef } from 'preact/hooks'
import { ActionButton, Modal, showToast } from '@forge-dev/ui'
import { errorText, postJson } from '../config/api.js'
import { VOICE_LANGUAGES, appendText, languageLabel, loadVoiceStatus, setVoiceLanguage, voiceLanguage, voiceStatus } from '../config/voice.js'
import { takesKey, useDictation, useRightOption } from '../hooks/useDictation.js'
import type { VoiceStatus } from '@forge-dev/core'
import { Command } from './Command.js'
import { IconButton } from '../shell/pieces.js'
import { inputValue } from './Field.js'

const RIGHT_OPTION = /Mac/.test(navigator.platform) ? 'Right ⌥' : 'Right Alt'

const formatMb = (bytes: number) => `${Math.round(bytes / 1048576)} MB`

interface VoiceButtonProps {
  onText: (text: string) => void
  disabled?: boolean
  // whether right Option dictates here; only one shown button should be active
  active?: boolean
  // what the text goes into, for the tooltip
  target?: string
  // a terminal's bar also picks the language here
  tone?: 'terminal' | 'field'
}

// nothing to pick until this machine can transcribe
export const VoiceLanguage: FunctionComponent = () => voiceStatus.value?.ready ? (
  <select class="o-pick o-bare" aria-label="Dictation language" title="The language you dictate in" value={voiceLanguage.value} onChange={(e) => setVoiceLanguage(e.currentTarget.value)}>
    {VOICE_LANGUAGES.map(code => <option key={code} value={code}>{code === 'auto' ? 'Speak any language' : `Speak ${languageLabel(code)}`}</option>)}
  </select>
) : null

export const VoiceButton: FunctionComponent<VoiceButtonProps> = ({ onText, disabled, active = true, target = 'the terminal', tone = 'terminal' }) => {
  const button = useRef<HTMLSpanElement>(null)
  const { phase, phaseRef, seconds, setupOpen, closeSetup, start, stop } = useDictation(onText)

  // with Shift, right Option is the spoken start (VoiceCommand), not dictation
  useRightOption(active && !disabled, { accepts: (e) => !e.shiftKey && takesKey(button.current), phaseRef, start, stop, element: () => button.current })

  const recording = phase === 'recording'
  const waiting = phase === 'opening' || phase === 'transcribing'
  const label = recording ? 'Stop and write it' : phase === 'opening' ? 'Opening the microphone' : phase === 'transcribing' ? 'Writing what you said'
    : voiceStatus.value && !voiceStatus.value.ready ? 'Set up voice input' : 'Speak instead of typing'
  const hint = recording ? 'Stop and write it. Esc cancels'
    : label === 'Speak instead of typing' ? `Dictate into ${target}. Hold right Option to talk, or tap it to start and stop` : label

  return (
    <span class="o-voice" ref={button} data-dictates={active && !disabled ? '' : undefined}>
      {recording && <span class="o-rec">{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</span>}
      {tone === 'terminal' && <VoiceLanguage />}
      {phase === 'idle' && voiceStatus.value?.ready && <kbd class="o-vkey" aria-hidden="true">{RIGHT_OPTION}</kbd>}
      <IconButton class={`o-mic ${recording ? 'o-on' : ''} ${waiting ? 'o-wait' : ''}`} icon={waiting ? 'spin' : 'mic'} label={label} hint={hint} aria-pressed={recording} aria-busy={waiting} disabled={disabled || waiting} onClick={() => (recording ? stop() : void start())} />
      {setupOpen && <VoiceSetup onClose={closeSetup} />}
    </span>
  )
}

// right padding a field gives its microphone
export const FIELD_MIC_PAD = '44px'

// a microphone pinned inside a text field's right edge; the field needs FIELD_MIC_PAD
export const FieldVoice: FunctionComponent<{ target: string; onText: (text: string) => void; disabled?: boolean; bottom?: boolean }> = ({ bottom, ...props }) => (
  <span class={`o-fvoice ${bottom ? 'o-low' : ''}`}><VoiceButton tone="field" {...props} /></span>
)

// a textarea whose microphone appends what it hears
export const VoiceTextarea: FunctionComponent<{ value: string; onValue: (value: string) => void; target: string; rows: number; placeholder: string; style?: JSX.CSSProperties; disabled?: boolean }> = ({ value, onValue, target, rows, placeholder, style, disabled }) => (
  <div class="relative">
    <textarea
      rows={rows}
      placeholder={placeholder}
      class="field w-full"
      style={{ ...style, paddingRight: FIELD_MIC_PAD }}
      value={value}
      onInput={(e) => onValue(inputValue(e))}
    />
    <FieldVoice bottom target={target} disabled={disabled} onText={(text) => onValue(appendText(value, text))} />
  </div>
)

export const VoiceSetup: FunctionComponent<{ onClose: () => void }> = ({ onClose }) => {
  const status = voiceStatus.value

  // poll while the model downloads, and once more when the dialog opens
  useEffect(() => {
    void loadVoiceStatus()
    if (!status?.download) return
    const timer = setInterval(() => { if (document.visibilityState === 'visible') void loadVoiceStatus() }, 1000)
    return () => clearInterval(timer)
  }, [!!status?.download])

  const download = async () => {
    try {
      voiceStatus.value = await postJson<VoiceStatus>('/api/voice/model', {})
    } catch (err) {
      showToast(errorText(err), 'error')
    }
  }

  const progress = status?.download
  const footer = <ActionButton label={status?.ready ? 'Done' : 'Close'} variant={status?.ready ? 'primary' : 'secondary'} onClick={onClose} />

  return (
    <Modal open title="Voice input" onClose={onClose} footer={footer} width={480}>
      <p style={{ fontSize: '13px', color: 'var(--ink-2)', margin: '0 0 14px' }}>
        Dictation works with every harness: Orky records, transcribes on this machine with Whisper and writes the text where you are, without sending it. The audio never leaves the machine.
      </p>
      {!status ? <p style={{ fontSize: '12px', color: 'var(--ink-3)', margin: 0 }}>Reading what this machine has</p> : (
        <>
          <Step done={!!status.binary} title="Install whisper.cpp">
            {status.binary
              ? <span class="mono" style={{ fontSize: '12px' }}>{status.binary}</span>
              : (
                <span class="flex items-center" style={{ gap: '8px' }}>
                  <Command text={status.install} />
                  <ActionButton label="Check again" variant="secondary" size="sm" onClick={() => void loadVoiceStatus()} />
                </span>
              )}
          </Step>
          <Step done={status.model.present} title={`Download the ${status.model.name} model (multilingual, about 470 MB)`}>
            {status.model.present
              ? <span class="mono" style={{ fontSize: '12px' }}>{status.model.path}</span>
              : progress
                ? <span style={{ fontSize: '12px' }}>Downloading, {formatMb(progress.received)}{progress.total ? ` of ${formatMb(progress.total)}` : ''}</span>
                : (
                  <span class="flex items-center" style={{ gap: '8px' }}>
                    <ActionButton label="Download" variant="primary" size="sm" onClick={download} />
                    {status.downloadError && <span style={{ fontSize: '12px', color: 'var(--red-ink)' }}>{status.downloadError}</span>}
                  </span>
                )}
          </Step>
        </>
      )}
    </Modal>
  )
}

const Step: FunctionComponent<{ done: boolean; title: string }> = ({ done, title, children }) => (
  <div class="flex" style={{ gap: '10px', marginBottom: '12px' }}>
    <span class={done ? 'i-lucide-circle-check' : 'i-lucide-circle'} style={{ width: '16px', height: '16px', flexShrink: 0, marginTop: '2px', color: done ? 'var(--green)' : 'var(--ink-3)' }} />
    <div class="min-w-0" style={{ display: 'grid', gap: '4px' }}>
      <span style={{ fontSize: '13px', fontWeight: 600 }}>{title}</span>
      {children}
    </div>
  </div>
)
