import { NotSent, sendClaude } from './claude.mjs'
import { sendCodex, waitForAnswer } from './codex.mjs'
import { answer, checkBody, newTag, toClaude, toCodex } from './envelope.mjs'
import { conversation, messageLimit, release, reserve, setCodex } from './state.mjs'

/** Gives the messages back only when they certainly did not go; after a doubt they stay counted. */
async function keepOrRelease(turn, send) {
  try {
    return await send()
  } catch (e) {
    if (e instanceof NotSent) release(turn)
    throw e
  }
}

/** Queues a question for Codex. Its answer is fetched with `readAnswer`. */
export async function ask({ id, thread, from, body }) {
  checkBody(body)
  const tag = newTag()
  const turn = reserve({ id, claude: from, codex: thread, tag, messages: 2 })
  const codex = await keepOrRelease(turn, () => sendCodex(turn.codex, toCodex({ ...turn, from: turn.claude, body })))
  if (codex !== turn.codex) setCodex(turn.id, codex)
  return { ...turn, codex }
}

/** The answer to a conversation's last question, or undefined when Codex is not done within `seconds`. */
export async function readAnswer(id, seconds) {
  const c = conversation(id)
  if (!c) throw new Error(`There is no conversation "${id}".`)
  if (!c.tag) throw new Error(`Conversation ${id} has no question to Codex yet.`)
  const body = await waitForAnswer(c.codex, c.tag, seconds)
  return body === undefined ? undefined : answer({ codex: c.codex, id, n: c.count, limit: messageLimit(), body })
}

/** A message Codex sends by itself, always in a new conversation. */
export async function tell({ to, thread, sandbox, body }) {
  checkBody(body)
  if (!to) throw new Error('Give the name of a Claude Code session.')
  const turn = reserve({ claude: to, codex: thread, messages: 1 })
  await keepOrRelease(turn, () => sendClaude(to, toClaude({ ...turn, codexThread: thread, sandbox, body })))
  return turn
}
