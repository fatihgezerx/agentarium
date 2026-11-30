---
name: open
description: "Open Agentarium, the 3D aquarium of your agents: who works, who naps, tokens and context use."
user-invocable: true
allowed-tools: Bash
---
Start the office server (it keeps running in the background and is reused) and show the address:

```bash
node "${CLAUDE_PLUGIN_ROOT}/office/start.mjs"
```

Then tell the user the address in one line. If the Claude desktop browser pane is available, open the address there; otherwise the user opens it in any browser. The office listens on 127.0.0.1 only. It fills from this plugin's hooks as agents work; nothing leaves the machine.
