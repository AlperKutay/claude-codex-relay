import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'
import { createInterface } from 'node:readline'

const TIMEOUT = 30_000

/** The request never reached the other side: the message can be given back to the conversation. */
export class NotSent extends Error {}

/**
 * Calls one tool of `claude mcp serve`. That server also offers Bash, Edit and more, which is why it is used only
 * from here and never registered in Codex: a read-only Codex would get an unsandboxed shell through it.
 */
function callTool(name, args) {
  // Without the parent session's variables the message counts as a stranger's, and that session's own
  // inbound rules (its user's approval included) apply to it.
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^CLAUDE(CODE|_CODE)/.test(k)))
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CCRELAY_CLAUDE_BIN || 'claude', ['mcp', 'serve'], { env, stdio: ['pipe', 'pipe', 'ignore'] })
    let called = false
    let settled = false
    const finish = (fn, value) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      child.kill()
      fn(value)
    }
    const fail = (text) => finish(reject, called ? new Error(`${text} The message may or may not have arrived.`) : new NotSent(text))
    const timer = setTimeout(() => fail('Claude Code did not answer in time.'), TIMEOUT)
    const write = (message) => child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`)
    child.on('error', (e) => fail(`Claude Code could not be started (${e.code}).`))
    child.on('exit', () => fail('Claude Code closed the connection.'))
    child.stdin.on('error', () => {})
    createInterface({ input: child.stdout }).on('line', (line) => {
      let m
      try {
        m = JSON.parse(line)
      } catch {
        return
      }
      if (m.id === 1) {
        if (m.error) return fail(`Claude Code refused the connection: ${m.error.message}`)
        write({ method: 'notifications/initialized' })
        called = true
        write({ id: 2, method: 'tools/call', params: { name, arguments: args } })
      } else if (m.id === 2) {
        const text = m.result?.content?.map((c) => c.text ?? '').join('\n') ?? ''
        if (m.error || m.result?.isError) return finish(reject, new NotSent(m.error?.message || text || 'Claude Code refused the call.'))
        try {
          finish(resolve, JSON.parse(text))
        } catch {
          fail('Claude Code gave an answer that could not be read.')
        }
      }
    })
    write({
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'ccrelay', version: '0.1.0' } },
    })
  })
}

export async function listClaude() {
  const { sections = [] } = await callTool('ListAgents', {})
  return sections
    .filter((s) => s.kind === 'sessions')
    .flatMap((s) => s.rows ?? [])
    .map(({ name, ref, status }) => ({ name, ref, status }))
}

export async function sendClaude(to, message) {
  const r = await callTool('SendMessage', { to, summary: 'ccrelay message', message })
  if (r.success !== true) throw new NotSent(r.message || 'Claude Code did not take the message.')
}

/** The name of the Claude session this command runs in, from the socket path Claude Code gives its commands. */
export function ownName() {
  const pid = basename(process.env.CLAUDE_CODE_MESSAGING_SOCKET || '').match(/^(\d+)\.sock$/)?.[1]
  if (!pid) return undefined
  try {
    const dir = process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude')
    return JSON.parse(readFileSync(join(dir, 'sessions', `${pid}.json`), 'utf8')).name
  } catch {
    return undefined
  }
}
