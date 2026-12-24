#!/usr/bin/env node
// Stands in for `codex queue`, `codex app-server` and `codex mcp`.
import { appendFileSync, readFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
const argv = process.argv.slice(2)
appendFileSync(process.env.FAKE_LOG, `${JSON.stringify({ to: 'codex', argv })}\n`)
if (argv[0] === 'queue') {
  if (process.env.FAKE_CODEX === 'refuse') {
    console.error('no such thread')
    process.exit(1)
  }
  console.log('Queued message 01a00000-0000-7000-8000-000000000009 for thread 01a00000-0000-7000-8000-000000000001.')
} else if (argv[0] === 'app-server') {
  const answer = (id, result) => console.log(JSON.stringify({ id, result }))
  const turns = () => {
    const queued = readFileSync(process.env.FAKE_LOG, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((l) => l.argv?.[0] === 'queue')
    return queued.map((q, i) => ({
      status: process.env.FAKE_CODEX === 'busy' ? 'interrupted' : 'completed',
      items: [
        { type: 'userMessage', content: [{ type: 'text', text: q.argv[2] }] },
        { type: 'agentMessage', phase: 'commentary', text: 'looking' },
        { type: 'agentMessage', phase: 'final_answer', text: `answer ${i + 1}` },
      ],
    })).reverse()
  }
  createInterface({ input: process.stdin }).on('line', (line) => {
    const m = JSON.parse(line)
    if (m.method === 'initialize') answer(m.id, {})
    if (m.method === 'thread/list') answer(m.id, { data: [{ id: 'T1', name: null, preview: 'fix the login', cwd: '/tmp/p', updatedAt: 1 }] })
    if (m.method === 'thread/turns/list') answer(m.id, { data: turns() })
  })
}
