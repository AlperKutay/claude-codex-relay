#!/usr/bin/env node
// Stands in for `claude mcp serve`: records what it is asked, answers as FAKE_CLAUDE says.
import { appendFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
const mode = process.env.FAKE_CLAUDE ?? 'ok'
const out = (m) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...m })}\n`)
createInterface({ input: process.stdin }).on('line', (line) => {
  const m = JSON.parse(line)
  if (m.method === 'initialize') return out({ id: m.id, result: {} })
  if (m.method !== 'tools/call') return
  const { name, arguments: args } = m.params
  appendFileSync(process.env.FAKE_LOG, `${JSON.stringify({ to: 'claude', name, args, argv: process.argv.slice(2), env: Object.keys(process.env).filter((k) => k.startsWith('CLAUDE')) })}\n`)
  if (mode === 'crash') process.exit(1)
  const answer = name === 'ListAgents'
    ? { sections: [{ kind: 'sessions', rows: [{ name: 'api work', ref: 'aaa111', status: 'idle' }] }, { kind: 'other', rows: [{ name: 'no' }] }] }
    : mode === 'refuse' ? { success: false, message: 'no such session' } : { success: true, message: 'sent' }
  out({ id: m.id, result: { content: [{ type: 'text', text: JSON.stringify(answer) }] } })
})
