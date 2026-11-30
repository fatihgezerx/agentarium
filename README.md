# Agentarium

A small aquarium for your AI agents. Open it next to Claude Code and watch your team work: every agent is a little character at its own desk inside a glass tank, typing when it has a task and napping when it does not. Tokens and cost are counted per agent, and you can hand out tasks, skills and models from the same screen.

Everything runs on your own computer. Nothing is sent anywhere.

## What it does

- **Live 3D view.** Rooms for departments, a lobby for the CEO (your main Claude Code session), fish and bubbles around the tank. Click a character to fly the camera to it and read its role, model, skills and tools.
- **Real data.** Plugin hooks report what Claude Code is doing: which agent works, on what, and how many tokens it used. The office follows one session (you pick which) so other sessions on your machine do not pollute the numbers.
- **Give tasks.** Type to the CEO, or open an agent and give it a task. Tasks run as a separate headless `claude -p` run in your project folder, with the model and effort you choose.
- **Skills and models.** Hand a skill to one agent, a whole room, or every agent, filtered by the plugin it comes from. Change an agent's model and keep the pack's recommended one marked.
- **Setup.** Agentarium finds the agents on your machine (your own, the project's, installed plugins, folders you add) and builds rooms for the packs you tick. It recognises the Claude Code Game Studios team and keeps its departments.
- **Rooms, colors, titles.** Add rooms, rename them in two languages, pick colors, move agents, create new agents. English and Turkish built in.

## Characters

The built-in character is a plain round blob in the room's colour. You can swap the look of the CEO, of all agents at once, or of a single agent (Settings → Characters, or the *Look* menu on an agent's card).

More characters come as packs: any `.js` file in `~/.claude/agentarium/skins/` is loaded when the page starts and can add skins with `registerSkin()` (see `office/web/people.js` for the small API and the blob as an example). Packs stay on your machine; Agentarium does not ship third-party characters.

## Install

```
claude plugin marketplace add fatihgezerx/agentarium
claude plugin install agentarium@agentarium
```

Or from a local clone: `claude plugin marketplace add C:\path\to\agentarium`.

Open it with `/agentarium:open` in a Claude Code session. That starts the local server and prints the address (`http://127.0.0.1:8797`), and makes that session the one the aquarium follows. The server also starts by itself when a session begins.

Requirements: Claude Code and Node 18 or newer. For tasks sent from the aquarium the `claude` command must be signed in (`claude auth login`).

## How it works

- `hooks/hooks.json` forwards Claude Code hook events (session, prompt, tool use, sub-agent start and stop) to a small Node server on `127.0.0.1`.
- The server reads the session transcripts only to count tokens (once per message, no message text is stored) and serves the page.
- The page is plain ES modules with a bundled copy of three.js. No build step, no CDN.
- Your settings (rooms, skills, models, followed session, folders) live in `~/.claude/agentarium/`. Skills and models are written into the `skills:` and `model:` lines of agent files you are allowed to edit; plugin cache copies are never touched.

## Privacy and safety

- The server listens on `127.0.0.1` only and rejects requests whose `Host` is not local. Actions that change something need a request from the page itself.
- Token counts and costs are estimates at list prices in `office/roster.json`, not your bill.
- Tasks run with `--permission-mode acceptEdits` by default (see `office/roster.json`).

## Credits and license

MIT, see `LICENSE`. three.js is bundled under its own MIT license (`office/web/vendor/LICENSE-three.txt`).

Agentarium works with the [Claude Code Game Studios](https://github.com/Donchitos/Claude-Code-Game-Studios) team by Donchitos (MIT) when it is installed, but does not include or copy its agents or skills; it only knows their names to keep their department layout.

Not affiliated with Anthropic. "Claude" and "Claude Code" are Anthropic's trademarks.
