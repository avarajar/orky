import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { AutoApproveVerdict, AutoApproveView, CWSession, FoundPullRequest } from './cw-types.js'
import { isObject } from './claude-connectors.js'
import { writePrivateFile } from './private-file.js'
import { approvePullRequest } from './pull-request-approve.js'
import { readChanges, readFeedback, type ReviewFeedback } from './review-feedback.js'
import { allMet, judgePrompt, parseVerdicts, settledVerdict } from './review-judge.js'
import { createLimiter, type Runner } from './task-review.js'

const TICK_MS = 120_000
const FORGET_MS = 30 * 24 * 3_600_000
const MAX_TRIES = 3

interface AutoApproveRecord extends AutoApproveView {
  // the commit and comments the verdicts are about
  judged?: string
  tries?: number
}

export interface AutoApproveDeps {
  file: string
  getSession: (project: string, sessionDir: string) => CWSession | null
  // the review's pull request, read again from GitHub
  pullRequest: (key: string, session: CWSession) => Promise<FoundPullRequest | null>
  cwd: (session: CWSession) => string
  run: Runner
  // one agent run without tools under an account; its answer
  ask: (account: string, prompt: string) => Promise<string>
  // an approval, something missing or a check that keeps failing
  onResult?: (key: string, view: AutoApproveView) => void
  now?: () => number
}

const signatureOf = (pr: FoundPullRequest, feedback: ReviewFeedback): string =>
  createHash('sha256').update(JSON.stringify([pr.headRefOid, feedback.requests.map(r => [r.id, r.text, r.settled])])).digest('hex')

// why an open pull request is not checked yet, or null when it can be
function waitingFor(pr: FoundPullRequest, feedback: ReviewFeedback): string | null {
  if (!pr.viewer) return 'GitHub did not say who opened it; Orky will look again'
  if (feedback.draft) return 'You have a review on GitHub you have not submitted'
  if (!feedback.requests.length) return 'Waiting for your comments on GitHub'
  if (!feedback.seenCommit) return 'Orky cannot tell which commit your comments are about'
  if (feedback.seenCommit === pr.headRefOid) return 'Waiting for commits after your comments'
  if (pr.isDraft) return 'It is a draft'
  if (pr.checks === 'pending') return 'Waiting for its checks to finish'
  return pr.checks === 'failing' ? 'Waiting for its checks to pass' : null
}

/** Approves a review's pull request once the changes the person asked for are in, only where they switched it on */
export class AutoApprove {
  private records: Record<string, AutoApproveRecord> = {}
  private running = new Map<string, Promise<void>>()
  private timer: ReturnType<typeof setInterval> | null = null
  private limit = createLimiter(2)
  private now: () => number

  constructor(private deps: AutoApproveDeps) {
    this.now = deps.now ?? Date.now
    this.load()
  }

  start(): void {
    if (this.timer) return
    this.timer = setInterval(() => { void this.tick() }, TICK_MS)
    this.timer.unref?.()
    void this.tick()
  }

  dispose(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
    // a check still running must not approve after this
    this.records = {}
  }

  views(): Record<string, AutoApproveView> {
    return Object.fromEntries(Object.entries(this.records).map(([key, { on, state, detail, at, head, verdicts }]) => [key, { on, state, detail, at, head, verdicts }]))
  }

  // a new record each time, so a check that was running for the old one can no longer approve
  set(key: string, on: boolean): AutoApproveView {
    this.records[key] = { on, state: on ? 'waiting' : 'off', detail: on ? 'Looking at the pull request' : '', at: this.stamp(), head: null, verdicts: [] }
    this.save()
    if (on) void (this.running.get(key) ?? Promise.resolve()).then(() => this.check(key))
    return this.views()[key]
  }

  async tick(): Promise<void> {
    await Promise.all(Object.keys(this.records).filter(key => this.records[key].on).map(key => this.check(key)))
  }

  check(key: string): Promise<void> {
    const running = this.running.get(key)
    if (running) return running
    const record = this.records[key]
    if (!record?.on) return Promise.resolve()
    const next = this.limit(() => this.look(key, record))
      .catch((err: unknown) => this.fail(key, record, err instanceof Error ? err.message : String(err)))
      .finally(() => this.running.delete(key))
    this.running.set(key, next)
    return next
  }

  private stamp = () => new Date(this.now()).toISOString()

  private current = (key: string, record: AutoApproveRecord) => this.records[key] === record && record.on

  private say(key: string, record: AutoApproveRecord, change: Partial<AutoApproveRecord>): void {
    if (this.records[key] !== record) return
    if (Object.entries(change).every(([name, value]) => record[name as keyof AutoApproveRecord] === value)) return
    Object.assign(record, change, { at: this.stamp() })
    this.save()
  }

  private tell(key: string, record: AutoApproveRecord): void {
    if (this.records[key] === record) this.deps.onResult?.(key, this.views()[key])
  }

  private fail(key: string, record: AutoApproveRecord, reason: string): void {
    const tries = (record.tries ?? 0) + 1
    this.say(key, record, tries < MAX_TRIES ? { state: 'waiting', detail: `${reason}; Orky will try again`, tries } : { state: 'error', detail: reason, tries })
    if (tries === MAX_TRIES) this.tell(key, record)
  }

  // the pull request and what the person wrote on it, read now
  private async read(key: string, session: CWSession) {
    const pr = await this.deps.pullRequest(key, session)
    if (!pr) return { pr: null, feedback: null, error: 'could not read the pull request' }
    if (pr.state !== 'OPEN') return { pr, feedback: null, error: null }
    const feedback = await readFeedback(this.deps.run, this.deps.cwd(session), pr)
    return feedback.ok ? { pr, feedback: feedback.value, error: null } : { pr, feedback: null, error: feedback.error }
  }

  private async look(key: string, record: AutoApproveRecord): Promise<void> {
    if (!this.current(key, record)) return
    const at = key.indexOf('::')
    const session = this.deps.getSession(key.slice(0, at), key.slice(at + 2))
    const stop = (detail: string) => this.say(key, record, { on: false, state: 'off', detail })
    const wait = (detail: string) => this.say(key, record, { state: 'waiting', detail })
    if (!session || session.status !== 'active') return stop('The review was closed')

    const { pr, feedback, error } = await this.read(key, session)
    if (error) return wait(`Could not read GitHub: ${error}`)
    if (!pr || !feedback) return stop(pr?.state === 'MERGED' ? 'It was merged' : 'It was closed')
    if (pr.viewer?.author) return stop('You opened this pull request')
    if (pr.viewer?.approval === 'latest') return stop('You already approved it')
    const signature = signatureOf(pr, feedback)
    const known = record.judged === signature
    // nothing moved since the last answer, so asking again would only spend tokens
    if (known && record.state === 'missing') return
    if (known && record.state === 'error' && (record.tries ?? 0) >= MAX_TRIES) return
    const waiting = waitingFor(pr, feedback)
    if (waiting) return wait(waiting)

    if (!known) this.say(key, record, { judged: signature, tries: 0, verdicts: [], head: pr.headRefOid })
    this.say(key, record, { state: 'checking', detail: 'Checking whether your changes are in' })
    if (!record.verdicts.length) this.say(key, record, { verdicts: await this.judge(session, pr, feedback) })
    if (!this.current(key, record)) return
    if (!allMet(record.verdicts)) {
      const open = record.verdicts.filter(v => v.verdict === 'not_done' || v.verdict === 'unsure').length
      this.say(key, record, { state: 'missing', detail: open ? `${open} of your ${record.verdicts.length} comments still need${open === 1 ? 's' : ''} a look` : 'None of your comments asks for a change' })
      return this.tell(key, record)
    }

    // the check takes a while: approve only if the commit, the comments, the checks and the switch are still the same
    const again = await this.read(key, session)
    if (!again.pr || !again.feedback || again.pr.viewer?.approval === 'latest' || signatureOf(again.pr, again.feedback) !== signature || waitingFor(again.pr, again.feedback)) return wait('It changed during the check; Orky will look again')
    if (!this.current(key, record)) return
    // the switch is read last, after GitHub answered
    const latest = async () => {
      const found = await this.deps.pullRequest(key, session)
      return this.current(key, record) ? found : null
    }
    const approved = await approvePullRequest(this.deps.run, this.deps.cwd(session), pr.headRefOid, latest)
    if (!this.current(key, record)) return
    if (!approved.ok) return this.fail(key, record, approved.error)
    // the list and the session share this reading, so it must know of the approval before they hear of it
    await this.deps.pullRequest(key, session).catch(() => null)
    this.say(key, record, { on: false, state: 'approved', detail: 'Approved automatically: your changes are in' })
    this.tell(key, record)
  }

  private async judge(session: CWSession, pr: FoundPullRequest, feedback: ReviewFeedback): Promise<AutoApproveVerdict[]> {
    const open = feedback.requests.filter(r => !r.settled)
    const settled = feedback.requests.filter(r => r.settled).map(settledVerdict)
    if (!open.length) return settled
    // from the commit of the oldest comment, so every request sees all that came after it
    const from = [...open].sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt)).find(r => r.commit)?.commit ?? feedback.seenCommit!
    const changes = await readChanges(this.deps.run, this.deps.cwd(session), pr, from, open.flatMap(r => r.path ?? []))
    if (!changes.ok) throw new Error(`could not read the new commits: ${changes.error}`)
    const verdicts = parseVerdicts(await this.deps.ask(session.account, judgePrompt(open, changes.value)), open)
    if (!verdicts) throw new Error('the check gave no answer Orky can read')
    return [...verdicts, ...settled]
  }

  private load(): void {
    if (!existsSync(this.deps.file)) return
    try {
      const raw = JSON.parse(readFileSync(this.deps.file, 'utf-8')) as unknown
      if (!isObject(raw)) return
      for (const [key, value] of Object.entries(raw)) {
        if (!isObject(value) || typeof value.on !== 'boolean' || !Array.isArray(value.verdicts)) continue
        const record = value as unknown as AutoApproveRecord
        if (record.on || this.now() - Date.parse(record.at) < FORGET_MS) this.records[key] = record
      }
    } catch {
      // a broken file starts over with every switch off
    }
  }

  private save(): void {
    mkdirSync(dirname(this.deps.file), { recursive: true })
    writePrivateFile(this.deps.file, JSON.stringify(this.records))
  }
}
