---
name: folkstead-serve
description: Use when a live, isolated Folkstead preview should follow GitHub master on Windows.
---

# Folkstead master preview

Run a loopback Folkstead preview that follows `origin/master` in a dedicated
checkout. Use PowerShell 7.4 or later and the Node version in `.node-version`.

The runtime, including the detached worktree and separate SQLite data, lives
under `$env:LOCALAPPDATA\Folkstead\master-preview`. The preview uses web port 3232
and API port 3002.

From the Folkstead repository, prepare the worktree once if it is absent.

```powershell
git fetch origin master
$previewRuntime = Join-Path $env:LOCALAPPDATA 'Folkstead\master-preview'
New-Item -ItemType Directory -Force -Path $previewRuntime | Out-Null
git worktree add --detach (Join-Path $previewRuntime 'worktree') origin/master
```

Run the [launcher](scripts/folkstead-serve.ps1) from the repository root.

```powershell
pwsh -NoProfile -File .agents/skills/folkstead-serve/scripts/folkstead-serve.ps1 start
pwsh -NoProfile -File .agents/skills/folkstead-serve/scripts/folkstead-serve.ps1 status
pwsh -NoProfile -File .agents/skills/folkstead-serve/scripts/folkstead-serve.ps1 stop
```

`start` reuses an existing supervisor and waits for web and API health. `stop`
asks the supervisor to close its own processes and waits for it to finish.
Leave unrelated listeners running if a port is occupied. The preview survives
the launch shell closing and runs until stopped or Windows shuts down.

The supervisor fetches about every 60 seconds and fast-forwards only a clean,
detached checkout. On a new revision it installs frozen dependencies, starts the
API, then starts Vite. Vite hot-reloads frontend edits and reconnects open tabs
after a restart. See `master-preview.log` in the runtime directory for the
served revision and sync errors.

Return the verified [preview URL](http://127.0.0.1:3232) and its lifetime. Use a
separate browser profile when also running another Folkstead preview on
`127.0.0.1` because ports share local browser cookies.
