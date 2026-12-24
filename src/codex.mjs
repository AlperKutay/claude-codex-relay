import { execFile, spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { NotSent } from './claude.mjs'

const bin = () => process.env.CCRELAY_CODEX_BIN || 'codex'

/**
 * Queues a message for a Codex session and returns the session's id. An open session takes it at once. `--resume` is
 * left out on purpose: it would wake a closed session and let it work with nobody watching.
 */
export function sendCodex(thread, message) {
  return new Promise((resolve, reject) => {
    execFile(bin(), ['queue', `--thread=${thread}`, `--message=${message}`], { timeout: 30_000 }, (e, stdout, stderr) => {
      if (e?.killed) return reject(new Error('Codex did not answer in time. The message may or may not have arrived.'))
      if (e) return reject(new NotSent(`Codex did not take the message: ${(stderr || e.message).trim().slice(0, 500)}`))
      resolve(stdout.match(/for thread ([0-9a-f-]{36})/)?.[1] ?? thread)
    }).stdin?.end()
  })
}

/** Runs `use(request)` against an app server of its own. It only reads: no session is loaded, resumed or changed. */
async function withAppServer(use) {
  const child = spawn(bin(), ['app-server'], { stdio: ['pipe', 'pipe', 'ignore'] })
  const waiting = new Map()
  let id = 0
  let dead
  const die = (text) => {
    dead ??= new Error(text)
    for (const { reject } of waiting.values()) reject(dead)
    waiting.clear()
  }
  child.on('error', (e) => die(`Codex could not be started (${e.code}).`))
  child.on('exit', () => die('Codex closed the connection.'))
  child.stdin.on('error', () => {})
  createInterface({ input: child.stdout }).on('line', (line) => {
    let m
    try {
      m = JSON.parse(line)
    } catch {
      return
    }
    const w = waiting.get(m.id)
    if (!w || m.method) return
    waiting.delete(m.id)
    if (m.error) w.reject(new Error(`Codex refused ${w.method}: ${m.error.message}`))
    else w.resolve(m.result)
  })
  const request = (method, params) =>
    new Promise((resolve, reject) => {
      if (dead) return reject(dead)
      const timer = setTimeout(() => die('Codex did not answer in time.'), 15_000)
      const done = (fn) => (value) => {
        clearTimeout(timer)
        fn(value)
      }
      waiting.set(++id, { method, resolve: done(resolve), reject: done(reject) })
      child.stdin.write(`${JSON.stringify({ id, method, params })}\n`)
    })
  try {
    await request('initialize', { clientInfo: { name: 'ccrelay', version: '0.1.0' } })
    child.stdin.write(`${JSON.stringify({ method: 'initialized' })}\n`)
    return await use(request)
  } finally {
    child.kill()
  }
}

/** Recent Codex sessions, open or not. */
export const listCodex = (limit = 10) =>
  withAppServer(async (request) => {
    const { data } = await request('thread/list', { limit, sortKey: 'recency_at' })
    return data.map((t) => ({ id: t.id, name: t.name || t.preview?.slice(0, 60) || '', cwd: t.cwd, updatedAt: t.updatedAt }))
  })

const textOf = (item) => item.text ?? item.content?.map((c) => c.text ?? '').join('') ?? ''

/** The final answer of the turn that began with the message carrying `tag`; undefined when it is not there in time. */
export const waitForAnswer = (thread, tag, seconds) =>
  withAppServer(async (request) => {
    const until = Date.now() + seconds * 1000
    for (;;) {
      const { data } = await request('thread/turns/list', { threadId: thread, limit: 10, sortDirection: 'desc' })
      const turn = data.find((t) => t.items.some((i) => i.type === 'userMessage' && textOf(i).includes(`<${tag}>`)))
      const final = turn?.items.findLast((i) => i.type === 'agentMessage' && i.phase === 'final_answer')
      // Seen from outside, a turn that is still running reads "interrupted": only "completed" is an end.
      if (turn?.status === 'completed') return final ? textOf(final) : '(Codex ended its turn without an answer.)'
      if (Date.now() >= until) return undefined
      await new Promise((r) => setTimeout(r, 1_000))
    }
  })
