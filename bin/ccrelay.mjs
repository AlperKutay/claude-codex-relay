#!/usr/bin/env node
import { readFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { listClaude, ownName } from '../src/claude.mjs'
import { listCodex } from '../src/codex.mjs'
import { ask, readAnswer } from '../src/relay.mjs'
import { serve } from '../src/server.mjs'
import { setup, uninstall } from '../src/setup.mjs'
import { conversations, messageLimit } from '../src/state.mjs'

const HELP = `ccrelay: messages between open Claude Code and Codex sessions on this machine

  ccrelay setup                          register the tool server in Codex and the skill in Claude Code
  ccrelay uninstall                      take both back
  ccrelay list                           open Claude Code sessions and recent Codex sessions
  ccrelay codex <thread> [message]       ask a Codex session (id or exact name) and print its answer
  ccrelay reply <conversation> [message] ask again in the same conversation
  ccrelay read <conversation>            print the answer to the last question, if the wait ended before it
  ccrelay log                            conversations and how many messages each has used
  ccrelay mcp                            the tool server Codex starts

Without a message argument the message is read from stdin.
  --wait <seconds>         how long to wait for the answer, 0 to 3600 (100)
  --from <name>            name of the sending Claude Code session (found by itself inside one)
  CCRELAY_MAX_MESSAGES     messages per conversation, answers included, 2 to 20 (4)`

const body = (arg) => {
  if (arg !== undefined) return arg
  if (process.stdin.isTTY) throw new Error('Give the message as an argument or on stdin.')
  return readFileSync(0, 'utf8')
}

async function list() {
  const [claude, codex] = await Promise.allSettled([listClaude(), listCodex()])
  const show = (title, r, row) => {
    console.log(title)
    if (r.status === 'rejected') console.log(`  ${r.reason.message}`)
    else if (!r.value.length) console.log('  none')
    else for (const x of r.value) console.log(`  ${row(x)}`)
  }
  show('Claude Code (open)', claude, (s) => `${s.name} [${s.ref}]  ${s.status}`)
  show('Codex (recent, open or not)', codex, (t) => `${t.id}  ${t.name.replace(/\s+/g, ' ')}  ${t.cwd}  ${new Date(t.updatedAt * 1000).toLocaleString()}`)
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { from: { type: 'string' }, wait: { type: 'string', default: '100' }, help: { type: 'boolean', short: 'h' } },
  })
  const [command, target, message, extra] = positionals
  if (values.help || !command) return console.log(HELP)
  if (command === 'mcp') return serve()
  if (command === 'setup') return console.log(setup())
  if (command === 'uninstall') return console.log(uninstall())
  if (command === 'list') return list()
  if (command === 'log') {
    const all = Object.entries(conversations())
    if (!all.length) return console.log('No conversation yet.')
    for (const [id, c] of all) console.log(`${id}  ${c.count}/${messageLimit()}  Claude "${c.claude}"  Codex ${c.codex}  ${new Date(c.at).toLocaleString()}`)
    return
  }
  if (command === 'codex' || command === 'reply' || command === 'read') {
    if (!target) throw new Error(`Usage: ccrelay ${command} <${command === 'codex' ? 'thread' : 'conversation'}>`)
    if (extra !== undefined || (command === 'read' && message !== undefined)) throw new Error('Put the message in quotes, or give it on stdin.')
    const wait = Number(values.wait)
    if (!values.wait.trim() || !(wait >= 0 && wait <= 3600)) throw new Error('--wait takes 0 to 3600 seconds.')
    let id = target
    if (command !== 'read') {
      const from = values.from ?? ownName()
      if (command === 'codex' && !from) throw new Error('The sending session is not known; give its name with --from.')
      const turn = await ask({ ...(command === 'codex' ? { thread: target } : { id }), from, body: body(message) })
      id = turn.id
      console.error(`Queued for Codex ${turn.codex}, conversation ${id}.`)
    }
    const answer = await readAnswer(id, wait)
    return console.log(answer ?? `No answer yet. Codex is still working, waits for its user, was stopped, or the session is closed. Do not ask again; look later with: ccrelay read ${id}`)
  }
  throw new Error(`Unknown command "${command}". See ccrelay --help.`)
}

main().catch((e) => {
  console.error(`ccrelay: ${e.message}`)
  process.exitCode = 1
})
