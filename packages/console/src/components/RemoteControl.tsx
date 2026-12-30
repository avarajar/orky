import { type FunctionComponent } from 'preact'
import { useState } from 'preact/hooks'
import { copyText } from '../config/api.js'
import { remoteControl, type RemoteLink } from '../session/run.js'
import { isBusy } from '../state/actions.js'
import type { SessionView } from '../state/live.js'
import { Side } from './Side.js'

// the same session on claude.ai or in the Claude app
export const RemoteControl: FunctionComponent<{ s: SessionView }> = ({ s }) => {
  const [link, setLink] = useState<RemoteLink | null>(null)
  const busy = isBusy(`remote ${s.id}`)
  const start = async () => {
    const got = await remoteControl(s)
    if (got) setLink(got)
  }
  return (
    <Side title="Remote Control" aside={link ? 'On' : undefined}>
      <p class="o-sub">{link ? `Sign in to claude.ai as the ${link.account ?? s.account} account to use it.` : 'Go on with this session on claude.ai or in the Claude app.'}</p>
      <div class="o-acts">
        {link
          ? <><a class="o-btn" href={link.url} target="_blank" rel="noopener noreferrer">Open in Claude</a><button type="button" class="o-btn o-bare" onClick={() => copyText(link.url, 'Link')}>Copy link</button></>
          : <button type="button" class="o-btn" disabled={busy || !s.live} onClick={() => { void start() }}>{busy ? 'Turning it on' : 'Turn on'}</button>}
      </div>
    </Side>
  )
}
