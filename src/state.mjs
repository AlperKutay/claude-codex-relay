import { randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

export const HOURLY_LIMIT = 20
const HOUR = 3_600_000
const KEEP = 7 * 24 * HOUR
const STALE_LOCK = 10_000

export const stateDir = () =>
  process.env.CCRELAY_HOME || join(process.env.XDG_STATE_HOME || join(homedir(), '.local', 'state'), 'ccrelay')

export function messageLimit() {
  const n = Number(process.env.CCRELAY_MAX_MESSAGES || 4)
  if (!Number.isInteger(n) || n < 2 || n > 20) throw new Error('CCRELAY_MAX_MESSAGES must be a whole number from 2 to 20.')
  return n
}

const file = () => join(stateDir(), 'state.json')

function read() {
  let raw
  try {
    raw = readFileSync(file(), 'utf8')
  } catch (e) {
    if (e.code === 'ENOENT') return { conversations: {}, sent: [] }
    throw e
  }
  // A damaged file stops the relay: starting over would silently reset the limits.
  try {
    return JSON.parse(raw)
  } catch {
    throw new Error(`${file()} is damaged. Look at it, then remove it to start again.`)
  }
}

const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)

/** Runs `change` on the state while no other relay process can, and stores what it leaves. */
function update(change) {
  mkdirSync(stateDir(), { recursive: true, mode: 0o700 })
  const lock = join(stateDir(), 'lock')
  const until = Date.now() + 5_000
  for (;;) {
    try {
      mkdirSync(lock)
      break
    } catch (e) {
      if (e.code !== 'EEXIST') throw e
      let age = 0
      try {
        age = Date.now() - statSync(lock).mtimeMs
      } catch {}
      if (age > STALE_LOCK) rmSync(lock, { recursive: true, force: true })
      else if (Date.now() > until) throw new Error('Another ccrelay process holds the state; try again.')
      else pause(20)
    }
  }
  try {
    const state = read()
    const result = change(state)
    const tmp = `${file()}.${process.pid}`
    writeFileSync(tmp, JSON.stringify(state, null, 2), { mode: 0o600 })
    renameSync(tmp, file())
    return result
  } finally {
    rmSync(lock, { recursive: true, force: true })
  }
}

export const conversation = (id) => read().conversations[id]
export const conversations = () => read().conversations

/**
 * Takes messages from a conversation's share before anything is sent: two for a question to Codex (its answer is the
 * second), one for a message of Codex's own. Without an id a conversation is opened. The hourly limit covers every
 * conversation together, so opening new ones is no way around the first limit.
 */
export function reserve({ id, claude, codex, tag, messages }) {
  const limit = messageLimit()
  return update((state) => {
    const now = Date.now()
    state.sent = state.sent.filter((s) => now - s.at < HOUR)
    for (const [key, c] of Object.entries(state.conversations)) if (now - c.at > KEEP) delete state.conversations[key]
    if (id && !state.conversations[id]) throw new Error(`There is no conversation "${id}".`)
    const known = id ? state.conversations[id] : { count: 0 }
    if (known.count + messages > limit) {
      throw new Error(`Conversation ${id} has used ${known.count} of its ${limit} messages and has no room for this one. Stop here and summarise the result for your user.`)
    }
    if (state.sent.length + messages > HOURLY_LIMIT) {
      throw new Error(`${HOURLY_LIMIT} messages an hour is the limit and it is reached. Stop here and tell your user.`)
    }
    const key = id ?? randomBytes(3).toString('hex')
    const ticket = randomBytes(6).toString('hex')
    state.conversations[key] = {
      claude: claude ?? known.claude,
      codex: codex ?? known.codex,
      count: known.count + messages,
      tag: tag ?? known.tag,
      at: now,
    }
    for (let i = 0; i < messages; i++) state.sent.push({ ticket, at: now })
    return { ...state.conversations[key], id: key, n: known.count + 1, limit, ticket, messages }
  })
}

/** Gives messages back when they certainly did not go out. */
export function release({ id, ticket, messages }) {
  update((state) => {
    state.sent = state.sent.filter((s) => s.ticket !== ticket)
    const c = state.conversations[id]
    if (!c) return
    c.count -= messages
    if (c.count <= 0) delete state.conversations[id]
  })
}

/** Codex reports a thread's id only once the first message to its name is queued. */
export function setCodex(id, codex) {
  update((state) => {
    if (state.conversations[id]) state.conversations[id].codex = codex
  })
}
