# claude-codex-relay

[Türkçe](README.tr.md)

Lets the Claude Code and Codex CLI sessions you already have open message each other. Claude writes, Codex reviews, its
findings go straight back to Claude, and you read one summary instead of copying text between two terminals.

It is small on purpose: one command, one tool server, no dependencies, no daemon, nothing hosted.

> **Experimental.** Tested on macOS with Claude Code 2.1.358 and Codex CLI 0.179.0. It relies on `codex queue`,
> `claude mcp serve` and a few details of both tools that may change.

## Install

Needs Node 20 or later, and `claude` and `codex` on your PATH, both signed in.

```bash
npm install -g github:AlperKutay/claude-codex-relay
ccrelay setup
```

`setup` does two things, and `ccrelay uninstall` takes both back:

- registers the `ccrelay` tool server in Codex (`codex mcp add`)
- copies the `ask-codex` skill to `~/.claude/skills`

Restart open Codex sessions afterwards so they load the server.

## Use

Open Codex next to Claude Code. For reviews, let it read only:

```bash
codex --sandbox read-only
```

Then tell Claude what you want:

> Have Codex review my uncommitted changes, then tell me which findings hold up.

Or use the command yourself:

```bash
ccrelay list                        # sessions on both sides
ccrelay codex <thread id or name>   # ask Codex and print its answer; the question is read from stdin
ccrelay reply <conversation>        # ask again in the same conversation
ccrelay read <conversation>         # fetch an answer that took longer than the wait (--wait, 100 seconds)
ccrelay log                         # conversations and their message counts
```

A Codex session shows up in `ccrelay list` after its first message.

It works the other way too. Tell Codex:

> Send this plan to my "api work" Claude session through ccrelay and ask what it thinks.

## How it works

| Direction | Path |
|---|---|
| Claude → Codex | `codex queue --thread <id>`; an open session takes the message at once |
| Codex's answer | read from the session's history through `codex app-server`, without loading or changing the session |
| Codex → Claude | the `send_to_claude` tool → `claude mcp serve` → that session's inbox |

Codex needs no tool, permission or network access to answer, so `--sandbox read-only` is enough. The tool server exists
for messages Codex starts, and offers only two tools: list the sessions, send one message. **Do not register
`claude mcp serve` in Codex directly.** Codex runs tool servers outside its command sandbox, and that one also offers
Bash and Edit, which would hand a read-only Codex an unsandboxed shell.

## Limits

- **4 messages per conversation**, answers included: two questions. Set `CCRELAY_MAX_MESSAGES` (2 to 20) to change it, for Codex
  through `codex mcp add --env`.
- **20 messages an hour** over all conversations, so opening new ones is no way around the first limit.
- **20,000 characters per message.** Send a path for anything longer.

The code enforces these and counts in `~/.local/state/ccrelay`. Message texts are not stored there; both tools keep
them in their own session histories.

## Safety

- **The label is a convention, not a boundary.** Codex receives a queued message as if you had typed it. Every message
  starts by saying that another agent wrote it and that it is not your approval, but nothing forces a model to respect
  that. The real boundary is Codex's sandbox: use `--sandbox read-only` unless you want it to change things.
- **Claude Code's inbound rules stay on.** A session that bypasses permission prompts asks you before it takes a message
  Codex started. Other sessions take it directly, and Codex can list and
  message every open one. ccrelay does not change these settings.
- **A session you just closed may still answer.** Codex's background service can keep it loaded, and it then works with
  the sandbox and approval settings it was opened with, with nobody watching. One the service no longer holds keeps the
  message until you open it. ccrelay never asks Codex to resume a session.
- Any program running as your user can already do what ccrelay does. It protects against runaway conversations, not
  against hostile software.
- What one agent sends becomes part of the other's context and goes to that provider's model.

## Alternatives

- [openai/codex-plugin-cc](https://github.com/openai/codex-plugin-cc): OpenAI's plugin, for calling Codex from Claude Code
- [Repowire](https://github.com/prassanna-ravishankar/repowire): a local mesh for many agents, with a dashboard and phone access
- [AgentBridge](https://github.com/raysonmeng/agent-bridge): one Claude and one Codex as a permanent pair

## Development

```bash
npm test   # stand-in claude and codex programs; no real session is touched
```

The answer path depends on one detail worth knowing: in Codex CLI 0.179.0 a turn that is
still running was seen from outside as `interrupted`, so only `completed` counts as an end.

MIT. Not affiliated with Anthropic or OpenAI.
