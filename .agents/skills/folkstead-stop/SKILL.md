---
name: folkstead-stop
description: Use when the user explicitly asks to stop the Folkstead master preview.
---

# Stop the Folkstead master preview

Use only for an explicit stop request for the preview managed by
`.agents/skills/folkstead-serve/scripts/folkstead-serve.ps1`. Preserve the
preview runtime, detached worktree, `.folkstead-demo` data, logs, and auth
secret. Never kill a PID by guesswork and never stop an unknown listener.

From the repository root, request a cooperative stop and inspect ownership:

```powershell
pwsh -NoProfile -File .agents/skills/folkstead-serve/scripts/folkstead-serve.ps1 stop
pwsh -NoProfile -File .agents/skills/folkstead-serve/scripts/folkstead-serve.ps1 status
```

After the supervisor reports stopped, verify that ports 3232 and 3002 have no
listeners. If either port remains occupied, report the listener. Stop a
remaining process only after establishing that the preview supervisor started
it. Preserve runtime files and the worktree.
