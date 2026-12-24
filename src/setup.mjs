import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const skillDir = () => join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'), 'skills', 'ask-codex')
const codex = (...args) => execFileSync(process.env.CCRELAY_CODEX_BIN || 'codex', args, { stdio: ['ignore', 'pipe', 'pipe'] })

/** Only a skill this package wrote is replaced or removed. */
function skillIsOurs() {
  const file = join(skillDir(), 'SKILL.md')
  return !existsSync(file) || readFileSync(file, 'utf8').includes('ccrelay')
}

export function setup() {
  if (!skillIsOurs()) throw new Error(`${skillDir()} holds a different skill; nothing was changed.`)
  codex('mcp', 'add', 'ccrelay', '--', process.execPath, join(root, 'bin', 'ccrelay.mjs'), 'mcp')
  mkdirSync(skillDir(), { recursive: true })
  cpSync(join(root, 'skills', 'ask-codex', 'SKILL.md'), join(skillDir(), 'SKILL.md'))
  return `Codex: the "ccrelay" tool server is registered.\nClaude Code: the "ask-codex" skill is in ${skillDir()}.\nRestart open Codex sessions so they load the server.`
}

export function uninstall() {
  codex('mcp', 'remove', 'ccrelay')
  if (skillIsOurs()) rmSync(join(skillDir(), 'SKILL.md'), { force: true })
  return 'Removed the Codex tool server and the Claude Code skill.'
}
