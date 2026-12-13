---
name: folkstead-serve
description: Use when a live, isolated Folkstead preview should follow GitHub master on Windows.
---

# Folkstead master preview

Run a loopback Folkstead preview that follows `origin/master` in a dedicated
checkout. Use PowerShell 7.4 or later and the Node version in `.node-version`.

When starting the preview in T3 Code, rename this thread with `t3_thread_update`
(`action: "rename"`) to `Preview: master`. Skip this when the T3 thread tools
are unavailable.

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

Send `/folkstead-serve` to start the preview or `/folkstead-stop` to shut it down.
The T3 Code slash picker lists the skills as `/skill:folkstead-serve` and
`/skill:folkstead-stop`. Stopping preserves the worktree, demo data, and logs.

`start` reuses an existing supervisor and waits for web and API health. `stop`
asks the supervisor to close its own processes and waits for it to finish.
Leave unrelated listeners running if a port is occupied. The preview survives
the launch shell closing and runs until stopped or Windows shuts down.

Open **Local demo** in the account menu (or **Debug** when signed out), then use **Seed examples** to create the sample
communities and personas. Demo data lives in this checkout's ignored
`.folkstead-demo` directory. **Reset and reseed** clears all data in that demo
sandbox before recreating the examples. Ordinary local data lives separately.
Use the exact `http://127.0.0.1:3232` address for these actions. Requests from
`http://localhost:3232` fail the API's origin check.

The supervisor fetches about every 60 seconds and fast-forwards only a clean,
detached checkout. On a new revision it installs frozen dependencies, starts the
API, then starts Vite. Vite hot-reloads frontend edits and reconnects open tabs
after a restart. See `master-preview.log` in the runtime directory for the
served revision and sync errors.

Return the verified [local demo URL](http://127.0.0.1:3232/dev/demo) and the
preview's lifetime.
