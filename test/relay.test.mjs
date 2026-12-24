import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { server, THREAD, world } from './helpers.mjs'

const idOf = (text) => text.match(/[Cc]onversation (\w{6})/)[1]

test('a question prints its own answer, and a third question of a conversation is refused', async (t) => {
  const w = world(t)
  const first = await w.run(['codex', 'my thread', '--from', 'api work'], { input: 'review "$HOME" `x`\n' })
  assert.equal(first.code, 0, first.err)
  assert.match(first.out, /message 2 of 4[^]*\nanswer 1\n/)
  assert.doesNotMatch(first.out, /looking/)
  const id = idOf(first.out)
  assert.equal(w.state().conversations[id].codex, THREAD, 'the name was replaced by the id Codex reported')
  const { argv } = w.sent()[0]
  assert.equal(argv[1], '--thread=my thread')
  assert.ok(argv[2].includes('review "$HOME" `x`'))
  assert.ok(!argv.includes('--resume'))

  const second = await w.run(['reply', id, 'and now?'])
  assert.match(second.out, /message 4 of 4[^]*\nanswer 2\n/)
  const third = await w.run(['reply', id, 'again'])
  assert.equal(third.code, 1)
  assert.match(third.err, /used 4 of its 4 messages/)
  assert.equal(w.sent().length, 2, 'nothing more went out')
})

test('a wait that ends early says so, and the answer is read later without a new message', async (t) => {
  const w = world(t)
  const early = await w.run(['codex', THREAD, 'hi', '--from', 'a', '--wait', '0'], { env: { FAKE_CODEX: 'busy' } })
  assert.match(early.out, /No answer yet/)
  assert.doesNotMatch(early.out, /answer 1/)
  const id = Object.keys(w.state().conversations)[0]
  assert.match((await w.run(['read', id])).out, /\nanswer 1\n/)
  assert.equal(w.sent().length, 1)
  assert.equal(w.state().conversations[id].count, 2)
})

test('opening new conversations does not get around the hourly limit', async (t) => {
  const w = world(t)
  mkdirSync(w.env.CCRELAY_HOME)
  const sent = Array.from({ length: 19 }, (_, i) => ({ ticket: `${i}`, at: Date.now() }))
  writeFileSync(join(w.env.CCRELAY_HOME, 'state.json'), JSON.stringify({ conversations: {}, sent }))
  const r = await w.run(['codex', THREAD, 'hi', '--from', 'a'])
  assert.equal(r.code, 1)
  assert.match(r.err, /an hour/)
  assert.deepEqual(w.sent(), [])
})

test('questions asked at the same moment are all counted', async (t) => {
  const w = world(t, { CCRELAY_MAX_MESSAGES: '8' })
  const id = idOf((await w.run(['codex', THREAD, 'hi', '--from', 'a'])).out)
  const rest = await Promise.all(Array.from({ length: 6 }, () => w.run(['reply', id, 'again', '--wait', '0'])))
  assert.equal(rest.filter((r) => r.code === 0).length, 3)
  assert.equal(w.sent().length, 4)
})

test('a refused message is given back; one in doubt stays counted', async (t) => {
  const w = world(t)
  assert.equal((await w.run(['codex', THREAD, 'hi', '--from', 'a'], { env: { FAKE_CODEX: 'refuse' } })).code, 1)
  assert.deepEqual(w.state(), { conversations: {}, sent: [] })
  const refused = await server(t, { ...w.env, FAKE_CLAUDE: 'refuse' }).send({ to: 'api work', message: 'hi' })
  assert.match(refused.text, /no such session/)
  assert.deepEqual(w.state().sent, [])
  const doubt = await server(t, { ...w.env, FAKE_CLAUDE: 'crash' }).send({ to: 'api work', message: 'hi' })
  assert.match(doubt.text, /may or may not/)
  assert.equal(w.state().sent.length, 1)
})

test('a message Codex starts reaches Claude, who can ask back once', async (t) => {
  const w = world(t)
  const codex = server(t, w.env)
  const r = await codex.send({ to: 'api work', message: 'look at this' })
  assert.equal(r.isError, false, r.text)
  const { args } = w.sent()[0]
  assert.equal(args.to, 'api work')
  assert.match(args.message, /Codex sandbox: read-only/)
  const id = idOf(args.message)
  assert.match((await w.run(['read', id])).err, /no question/)
  assert.match((await w.run(['reply', id, 'why?'])).out, /message 3 of 4[^]*answer 1/)
  assert.equal((await w.run(['reply', id, 'and?'])).code, 1)
})

test('the tool needs the session Codex stamps on the call, a target and a text', async (t) => {
  const w = world(t)
  const codex = server(t, w.env)
  assert.match((await codex.send({ to: 'a', message: 'x' }, {})).text, /does not name its session/)
  assert.match((await codex.send({ message: 'x' })).text, /Give the name/)
  assert.match((await codex.send({ to: 'a' })).text, /empty/)
  assert.deepEqual(w.sent(), [])
})

test('Codex is offered two tools only, and the Claude side starts without the parent session variables', async (t) => {
  const w = world(t, { CLAUDECODE: '1', CLAUDE_CODE_MESSAGING_TOKEN: 'secret' })
  const codex = server(t, w.env)
  const { result } = await codex.request('tools/list')
  assert.deepEqual(result.tools.map((x) => x.name), ['list_claude_sessions', 'send_to_claude'])
  const listed = await codex.request('tools/call', { name: 'list_claude_sessions' })
  assert.equal(listed.result.content[0].text, 'api work [aaa111] idle')
  assert.deepEqual(w.log()[0].env, ['CLAUDE_CONFIG_DIR'])
  assert.equal((await codex.request('tools/call', { name: 'Bash', arguments: { command: 'id' } })).result.isError, true)
  assert.equal((await codex.request('nope')).error.code, -32601)
})

test('the sending session finds its own name', async (t) => {
  const w = world(t)
  mkdirSync(join(w.env.CLAUDE_CONFIG_DIR, 'sessions'), { recursive: true })
  writeFileSync(join(w.env.CLAUDE_CONFIG_DIR, 'sessions', '42.json'), JSON.stringify({ name: 'found me' }))
  assert.match((await w.run(['codex', THREAD, 'hi'])).err, /--from/)
  await w.run(['codex', THREAD, 'hi'], { env: { CLAUDE_CODE_MESSAGING_SOCKET: '/tmp/cc-socks/42.sock' } })
  assert.match(w.sent().at(-1).argv[2], /session "found me"/)
})

test('a damaged state file stops the relay instead of resetting the limits', async (t) => {
  const w = world(t)
  mkdirSync(w.env.CCRELAY_HOME)
  writeFileSync(join(w.env.CCRELAY_HOME, 'state.json'), '{')
  assert.match((await w.run(['codex', THREAD, 'hi', '--from', 'a'])).err, /damaged/)
  assert.deepEqual(w.sent(), [])
})

test('setup registers both sides, uninstall takes them back, and a stranger skill is left alone', async (t) => {
  const w = world(t)
  const skill = join(w.env.CLAUDE_CONFIG_DIR, 'skills', 'ask-codex', 'SKILL.md')
  assert.equal((await w.run(['setup'])).code, 0)
  assert.deepEqual(w.log()[0].argv.slice(0, 4), ['mcp', 'add', 'ccrelay', '--'])
  assert.equal(w.log()[0].argv.at(-1), 'mcp')
  assert.ok(existsSync(skill))
  assert.equal((await w.run(['uninstall'])).code, 0)
  assert.ok(!existsSync(skill))
  assert.equal((await w.run(['setup'])).code, 0, 'setup works again after uninstall')
  writeFileSync(skill, 'someone else')
  const calls = w.log().length
  assert.equal((await w.run(['setup'])).code, 1)
  assert.equal(readFileSync(skill, 'utf8'), 'someone else')
  assert.equal(w.log().length, calls)
})

test('list shows both sides', async (t) => {
  const { out } = await world(t).run(['list'])
  assert.match(out, /api work \[aaa111\] {2}idle/)
  assert.match(out, /T1 {2}fix the login {2}\/tmp\/p/)
})
