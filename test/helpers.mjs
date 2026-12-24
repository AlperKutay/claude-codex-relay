import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
export const cli = join(here, '..', 'bin', 'ccrelay.mjs')
export const THREAD = '01a00000-0000-7000-8000-000000000001'

export function world(t, extra = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'ccrelay-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const base = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(CLAUDE|CCRELAY|CODEX)/.test(k)))
  const env = {
    ...base,
    CCRELAY_HOME: join(dir, 'state'),
    CCRELAY_CLAUDE_BIN: join(here, 'fakes', 'claude.mjs'),
    CCRELAY_CODEX_BIN: join(here, 'fakes', 'codex.mjs'),
    CLAUDE_CONFIG_DIR: join(dir, 'claude'),
    FAKE_LOG: join(dir, 'log'),
    ...extra,
  }
  const run = (args, { input = '', env: more = {} } = {}) =>
    new Promise((resolve) => {
      const p = spawn(process.execPath, [cli, ...args], { env: { ...env, ...more } })
      let out = ''
      let err = ''
      p.stdout.on('data', (d) => (out += d))
      p.stderr.on('data', (d) => (err += d))
      p.on('close', (code) => resolve({ code, out, err }))
      p.stdin.on('error', () => {})
      p.stdin.end(input)
    })
  const sent = () => log().filter((l) => l.argv[0] === 'queue' || l.name === 'SendMessage')
  const log = () => (existsSync(env.FAKE_LOG) ? readFileSync(env.FAKE_LOG, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : [])
  const state = () => JSON.parse(readFileSync(join(env.CCRELAY_HOME, 'state.json'), 'utf8'))
  return { dir, env, run, log, sent, state }
}

/** The tool server as Codex talks to it. */
export function server(t, env) {
  const p = spawn(process.execPath, [cli, 'mcp'], { env })
  t.after(() => p.kill())
  const waiting = new Map()
  createInterface({ input: p.stdout }).on('line', (l) => {
    const m = JSON.parse(l)
    waiting.get(m.id)?.(m)
  })
  let id = 0
  const request = (method, params) =>
    new Promise((resolve) => {
      waiting.set(++id, resolve)
      p.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`)
    })
  const send = async (args, _meta = { threadId: THREAD, 'x-codex-turn-metadata': { sandbox_mode: 'read-only' } }) => {
    const { result } = await request('tools/call', { name: 'send_to_claude', arguments: args, _meta })
    return { text: result.content[0].text, isError: result.isError === true }
  }
  return { request, send }
}
