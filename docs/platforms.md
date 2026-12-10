# Platforms

pxsig runs on macOS, Linux and Windows, and CI tests every pull request on all three
(`.github/workflows/ci.yml`). Its engine is published for macOS (arm64, x64), Linux with glibc
(x64, arm64) and Windows (x64) (`scripts/make-platform-packages.mjs`); there is none for musl
(Alpine) or Windows on arm64, where `PXSIG_BIN` can name an engine built from source. This page
lists what differs between them.

## Programs pxsig starts

This is the whole list. pxsig's JavaScript starts programs through one module (`packages/pxsig/src/lib/spawn.mjs`),
which refuses any program not listed here; a test fails if any other module in the code pxsig and
the Storybook addon publish imports `node:child_process` (a check of the source files). The addon starts nothing itself: on `storybook build` it runs
`pxsig snapshot` through the workspace pxsig's `pxsig/spawn` export, that same module (pxsig 0.7.7
and later).

| Program                                                                                         | OS                                       | When                                                                                                                                                                                                                     | Why                                                                                                                                  | To avoid it                                           |
| ----------------------------------------------------------------------------------------------- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------- |
| `node` (the one running pxsig)                                                                  | all                                      | `pxsig serve`, `check`, `mcp`, `report`, repairs; `storybook build` with the addon (`pxsig snapshot`, no shell)                                                                                                          | pxsig runs its own parts as child processes                                                                                          | —                                                     |
| `pxsig` (the engine binary from `@pxsig/cli-<platform>-<arch>`, or `PXSIG_BIN`)                 | all                                      | checks, baselines, `affected`, `cat`, the server's engine, `dashboard check`                                                                                                                                             | signatures and comparisons are computed in Rust                                                                                      | —                                                     |
| `git`                                                                                           | all                                      | `approve` (the commit an approval was made on, the log's history), `snapshot`, repairs, `doctor` (`.psig` attributes), `serve`, `doctor` and the dashboard build in a pxsig checkout (the checkout's commit and changes) | reading the repository's history and attributes                                                                                      | —                                                     |
| `ps`                                                                                            | macOS, Linux                             | taking over a store lock with no token (an older pxsig) or one it cannot check                                                                                                                                           | the holder's start time, for a lock with no token (newer locks are proved by a file the holder keeps open)                           | —                                                     |
| `osascript`, then `open`                                                                        | macOS                                    | `pxsig serve`, once at start; `pxsig serve --link --open`                                                                                                                                                                | reuse an open Chrome tab on the dashboard, else open it in the default browser (macOS asks once whether Terminal may control Chrome) | `--no-open`                                           |
| `xdg-open`                                                                                      | Linux                                    | `pxsig serve`, once at start; `pxsig serve --link --open`                                                                                                                                                                | open the dashboard in the default browser                                                                                            | `--no-open`                                           |
| `pbcopy`                                                                                        | macOS                                    | `pxsig serve --link --copy` only                                                                                                                                                                                         | put the new dashboard link on the clipboard (the link on stdin)                                                                      | leave out `--copy`                                    |
| `wl-copy`, else `xclip -selection clipboard`                                                    | Linux                                    | `pxsig serve --link --copy` only                                                                                                                                                                                         | put the new dashboard link on the clipboard (the link on stdin)                                                                      | leave out `--copy`                                    |
| `fc-list : family style`                                                                        | Linux, only when fontconfig is installed | once per browser launch in a check or `pxsig serve`                                                                                                                                                                      | a sha256 of the installed font list for the render environment (`fonts.system`, informational); the list itself is not kept          | — (absent: the field is `null`)                       |
| `docker`                                                                                        | all                                      | only `pxsig browser start`, `stop` and `status` (`stop` and `status` only when a browser is recorded)                                                                                                                    | run, stop and inspect the browser container ([container.md](container.md))                                                           | do not run those commands; nothing else starts Docker |
| Chromium, from Playwright; when it is missing, the installed Google Chrome, then Microsoft Edge | all                                      | rendering stories                                                                                                                                                                                                        | Playwright starts the browser; pxsig asks it to ([which browser](#which-browser-renders))                                            | —                                                     |

The engine starts two of them itself, not through `spawn.mjs`: `git`, for `pxsig affected`, a
check's selection (the changed files, and records as they were at the base commit) and
`pxsig react --since`'s plan, and its own
binary, as the built-in React Compiler's worker processes (`react.compiler: "oxc"`).
`PXSIG_DEBUG=spawn` does not print those starts.

pxsig never starts a shell (`cmd.exe`, PowerShell, `sh`) or a system tool (`icacls`, `whoami`,
`rundll32`, `reg`, `schtasks`), and on Windows it starts nothing besides `node`, the engine, `git`
and the browser Playwright launches (and `docker`, only when someone runs `pxsig browser`):
`pxsig serve` prints the dashboard link, which the terminal makes clickable.

- **See every start:** `pxsig serve --debug` (or `PXSIG_DEBUG=spawn` for any command) prints each
  program and its arguments on stderr, as it starts it.
- **When a policy blocks one** (AppLocker, WDAC, a sandbox) and the start fails with `EACCES` or
  `EPERM`, the error names the program and points here. That holds for the starts that wait for
  their program (`spawnSync`, `execFile`); a start through `spawn` (the engine's long-lived
  process, a child `node`, the clipboard) gives Node's own error.
- **The Windows engine needs nothing installed besides Windows** (from 0.5.1): it links the C
  runtime statically, so no Visual C++ Redistributable (`VCRUNTIME140.dll`). CI and the release
  check every built `pxsig.exe` for it (`scripts/check-win-runtime.mjs`).

## Which browser renders

Stories render in Chromium, launched by the project's Playwright. pxsig tries, in this order, and
uses the first that starts:

| Order | Browser                                          | Playwright channel |
| ----- | ------------------------------------------------ | ------------------ |
| 1     | Playwright's own Chromium (`playwright install`) | none               |
| 2     | Google Chrome, installed on the machine          | `chrome`           |
| 3     | Microsoft Edge, installed on the machine         | `msedge`           |

- The fallback applies to the `chromium` engine only; a mode with `browser: "firefox"` or
  `"webkit"` launches that engine and nothing else.
- The channel a render used is part of its render environment (`browser.channel`, a major field;
  [configuration.md](configuration.md#env)): a render from Chrome or Edge, checked against a
  baseline that recorded Playwright's Chromium, reports `env-mismatch`.
- When none of the three starts, the error is the last one Playwright gave, which names Edge
  ([troubleshooting.md](troubleshooting.md#no-chromium)).
- With a browser endpoint (`pxsig browser start`, `--browser <ws>`, `PXSIG_BROWSER_WS`,
  `capture.browserEndpoint`), nothing is launched on this machine; the container's browser renders.
- These browsers are started by Playwright, not through `spawn.mjs`, so `PXSIG_DEBUG=spawn` does
  not print them.

## The container image

The same renders on every OS come from the pxsig container image: Docker Engine on Linux, Docker
Desktop, Colima or OrbStack on macOS, Docker Desktop (WSL 2) on Windows. It is optional; on a
machine without Docker, checks launch the local browser as before. See
[container.md](container.md#on-each-os).

## What pxsig keeps on this machine

Outside every repository, in a folder that belongs to the user, never the roaming profile:

| OS      | Folder                                                 |
| ------- | ------------------------------------------------------ |
| macOS   | `~/Library/Application Support/pxsig/`                 |
| Linux   | `$XDG_CONFIG_HOME/pxsig/` (default `~/.config/pxsig/`) |
| Windows | `%LOCALAPPDATA%\pxsig\`                                |

- `settings.json`: answers that describe this machine, written by `pxsig setup` in a later
  release. Written whole (a temporary file, then a rename). When it is missing, setup has not
  run and nothing else changes.
- On Windows, `tokens\<key>\serve-<port>.token` and `serve-<port>.mcp.token`, where `<key>` is the
  first 16 hex digits of the sha256 of the workspace's path: the server's file tokens
  ([server.md](server.md#guards)). On macOS and Linux they stay in the workspace's
  `node_modules/.cache/pxsig/` with mode 0600. On Windows a file mode protects nothing, and the
  user's profile folder is readable only by the user, SYSTEM and administrators, so pxsig changes
  no permission and runs no tool.

- Each clone's state folder, `<repo-key>/` (12 hex digits of a sha256 of the clone's shared git
  folder and its `origin` URL, so every worktree of a clone shares it; outside git, of the
  workspace's path): the warn-mode readiness tally
  (`readiness.ndjson`). It sits in the folder above on macOS and Windows; on Linux it is
  `$XDG_STATE_HOME/pxsig/<repo-key>/` (default `~/.local/state/pxsig/<repo-key>/`).

`pxsig doctor` prints the token files' folder (Approval guard files); `pxsig doctor --json` also
gives `machine.settings`, the path of `settings.json`.

## Paths and line endings

- Every path pxsig prints or writes into a record uses `/`, on Windows too.
- The repository's `.gitattributes` keeps text LF and images binary. `pxsig init` gives a new
  store `*.psig binary diff=psig`, `*.json text eol=lf` and `*.ndjson text eol=lf`, so a Windows
  checkout reads the records as they were written.
- `pxsig doctor` warns about store problems that show only on another OS: `line-endings` (a CRLF
  record, or `.psig` files git would convert) and `path-portability` (a baseline path Windows
  cannot hold, or two that differ only in case). See [integrity.md](integrity.md#setup-problems).

## Stopping the server

Ctrl+C (and Ctrl+Break in a Windows console) stops `pxsig serve` and releases the store lock. A
forced stop (a closed terminal, Task Manager, `kill -9`) leaves the lock behind; the next `pxsig
serve` or check finds it stale and takes it over, on Windows too, where the process id may already
belong to another program: a lock counts as held only while its holder keeps the file named by the
lock's token open, and the system closes that file when the process ends. A lock written on
another machine is never taken over: remove it by hand once that machine is done.

The store's records (baselines, the manifest, `check.json`, the integrity ledger) are written whole
(a temporary file, then a rename), and pxsig's JavaScript appends each log line in one write, so a
forced stop leaves the old file or the new one, never half of either; a line of the approval log
cut short is reported as `log-torn`. Not every file is written that way: a forced stop can leave
half of a render and its side files, of `node_modules/.cache/pxsig/browser.json`, or of the line
the engine appends to `history.ndjson`, which can take more than one write.
