# The container image

`ghcr.io/hydrotik/pxsig` is pxsig with its engine, Playwright's three browsers (Chromium, Firefox,
WebKit) and a fixed font set, on Ubuntu 24.04. Renders made in it are the same on every machine
that runs the same architecture of it, so baselines approved from amd64 renders stay valid in CI
and on every developer's machine that renders as amd64 ([architecture](#architecture)). Nothing
changes for anyone who does not use it: Docker is never required.

## Tags

| Tag                                      | Example                | Moves?                                                                                                                             |
| ---------------------------------------- | ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `<pxsig>-pw<playwright>`                 | `0.6.0-pw1.58.2`       | never: a multi-arch manifest over the two below                                                                                    |
| `<pxsig>-pw<playwright>-amd64`, `-arm64` | `0.6.0-pw1.58.2-amd64` | never                                                                                                                              |
| `<pxsig>-pw<playwright>-r<N>`            | `0.6.0-pw1.58.2-r2`    | never: a rebuild of the same pair, for example a base-image security fix; multi-arch, over its own `-r<N>-amd64` and `-r<N>-arm64` |

There is no `latest`. amd64 is the canonical architecture: approve baselines from amd64 renders.
Docker runs the multi-arch tag's variant for the machine it is on, so an arm64 machine runs the
arm64 variant unless told otherwise ([architecture](#architecture)).
Pick the tag whose Playwright is the one in your lockfile, and pin it by digest:

```
ghcr.io/hydrotik/pxsig:0.6.0-pw1.58.2@sha256:…
```

The image workflow's run summary prints each tag's digest. Every image is built by
`.github/workflows/image.yml` from the pxsig release on npm and carries a provenance attestation:

```bash
gh attestation verify oci://ghcr.io/hydrotik/pxsig:0.6.0-pw1.58.2 -R hydrotik/pxsig
```

After each pxsig release, an image is built for each Playwright version listed in
`packages/pxsig/src/lib/playwright-versions.json`; the list ships in the npm
package. A Playwright version can also be built for a published pxsig by hand (the workflow's
dispatch), after adding its base digest to `docker/base-images.json` ([base image](#base-image)). Images for older pairs stay published, unmaintained. The first image is pxsig 0.5.1's:
there is none for 0.5.0 or earlier.

## What is in it

| Part        |                                                                                                                                                                  |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Base        | `mcr.microsoft.com/playwright:v<playwright>-noble`, pinned by digest ([base image](#base-image)): the browsers and their system libraries                        |
| pxsig       | `pxsig@<version>` from npm under `/opt/pxsig`, with its Linux engine (`PXSIG_BIN=/opt/pxsig/engine/pxsig`)                                                       |
| Playwright  | the image's own `playwright@<version>` under `/opt/pxsig`; `PXSIG_PLAYWRIGHT` makes pxsig use it before the project's, so the driver always matches the browsers |
| Fonts       | the base image's set, drawn in grayscale and unhinted (`/etc/fonts/local.conf`); `io.pxsig.fonts` is the digest a render reports as `fonts.system`               |
| Environment | `PXSIG_NO_DELEGATE=1` (the image's pxsig runs, not the mounted project's), `PXSIG_IMAGE`, `PXSIG_IMAGE_REVISION`, `TZ=UTC`, `LANG=C.UTF-8`                       |
| Labels      | `org.opencontainers.image.*`, `io.pxsig.version`, `io.pxsig.playwright`, `io.pxsig.fonts`                                                                        |
| User        | `pwuser`, from the base image                                                                                                                                    |

## Base image

The image builds on `mcr.microsoft.com/playwright:v<playwright>-noble` by digest, not by tag alone:
`docker/base-images.json` records the digest of each Playwright version's multi-arch manifest list,
and the image workflow passes it to `docker/Dockerfile` as `BASE_DIGEST`. A Playwright version with
no digest there is refused. A tag upstream can move; the digest does not, so the base changes only
when `docker/base-images.json` changes on the branch the workflow runs from (main, for a release
build).

To move a digest (a new Playwright version, or a base-image security fix):

1. Read the current digest of the tag from the registry. It is the `docker-content-digest` header:

   ```bash
   curl -sSI -A "registry-client" -H "Accept: application/vnd.oci.image.index.v1+json" \
     -H "Accept: application/vnd.docker.distribution.manifest.list.v2+json" \
     https://mcr.microsoft.com/v2/playwright/manifests/v1.58.2-noble | grep -i docker-content-digest
   ```

2. Put it in `docker/base-images.json` in a pull request. The image workflow builds and
   smoke-tests the image for the first version in `playwright-versions.json` on that pull request.
3. After the merge, a release builds with it. To rebuild a published pair on the new base,
   dispatch the image workflow with `rebuild: r2` (or the next).
   A pxsig release before 0.7.9 builds from its own `docker/Dockerfile`, which names the base by
   tag alone.

## Mode (i): the whole check in the container

```bash
docker run --rm -v "$PWD":/work -w /work ghcr.io/hydrotik/pxsig:0.6.0-pw1.58.2@sha256:… \
  pxsig check --full --project design-system --storybook-static apps/storybook/storybook-static
```

On an arm64 machine add `--platform linux/amd64` after `docker run` to render as CI does
([architecture](#architecture)). Build Storybook first (`storybook build`); the check serves the
static build itself. Renders, `check.json` and diffs land in the mounted store. `pxsig serve` on
the host then reviews them, and an approval writes the render's environment into the baseline, not
the host's. If you run `pxsig check --full` with `docker exec` in a container where `pxsig serve`
holds the store, the check is handed to that server: it notes `PXSIG_PLAYWRIGHT` (the image sets it
for both) and refuses a gate variable (`PXSIG_THRESHOLD`, …) set in its environment, even one the
server has too ([cli.md](cli.md#pxsig-check---full)).

On Linux, bind-mounted files are created as the container's user; pass your own so they stay
yours:

```bash
docker run --rm --user "$(id -u):$(id -g)" -v "$PWD":/work -w /work ghcr.io/hydrotik/pxsig:… pxsig check --full
```

This is the mode for CI: the one-liner above, or the image as a job's `container:`. Set
`PXSIG_IMAGE_DIGEST` to the pinned digest so each render records it (an image cannot know its own
digest).

## Mode (ii): only the browser in the container

For the review loop on a Mac or Windows machine: Storybook, the engine and the dashboard run on the
host, and the screenshots come from the container's browser.

```bash
pxsig browser start                    # the image for this pxsig and the project's Playwright minor
pxsig browser start --platform linux/amd64   # on an arm64 machine: render as CI does
pxsig check --full --browser ws://127.0.0.1:3000/   # with the server stopped (beside it, --browser refuses)
PXSIG_BROWSER_WS=ws://127.0.0.1:3000/ pxsig serve   # dashboard re-checks render there too
pxsig browser status
pxsig browser stop
```

- `pxsig browser start [--image tag] [--port 3000] [--platform linux/amd64]` runs
  `playwright run-server` in the image, published on `127.0.0.1` only, and records the endpoint,
  image, digest and platform in `node_modules/.cache/pxsig/browser.json`. Without `--image`, the
  tag is `<this pxsig>-pw<v>`, where `<v>` is the version in the shipped list with the project's
  Playwright major.minor (Playwright needs only major.minor to match a browser server), the highest
  patch when several. When none has it, `start` exits 2 naming the built versions and `--image`;
  `--image` always overrides, for example for an image built by hand after this release.
- `--platform` (or `capture.browserPlatform` in the project's config) is passed to
  `docker run --platform`: `linux/amd64` or `linux/arm64`, any other value is a setup error.
  Without it Docker picks this machine's architecture, and on an arm64 machine
  `pxsig browser start` says so.
- `--browser <ws>`, `PXSIG_BROWSER_WS` or `capture.browserEndpoint` make every check and the server
  connect to that browser instead of launching one. The browser reaches the host's `localhost`
  (Storybook) through Playwright's `exposeNetwork`.
- The project's Playwright must have the image's major.minor: Playwright refuses any other pairing.
  `pxsig browser status` warns when they differ.
- The render environment then comes from the container's browser: its OS from the page, the image
  and digest from `browser.json`. `fonts.system` is `null` (the host cannot list the container's
  fonts; `fonts.probe` measures them).

|                         | (i) whole check in the container        | (ii) browser in the container                    |
| ----------------------- | --------------------------------------- | ------------------------------------------------ |
| Same pixels as CI       | when run as amd64 (`--platform`)        | when run as amd64 (`browser start --platform`)   |
| Speed on Apple silicon  | arm64 native, amd64 emulated; mount IO  | native Node and engine; amd64 browser emulated   |
| `pxsig serve` re-checks | on the host, unless serve uses (ii) too | in the container                                 |
| Playwright versions     | the image's, always matched             | the project's must match the image's major.minor |
| Storybook               | the static build in the mount           | the host's dev server or static build            |

## On each OS

| OS      |                                                                                                                                                                   |
| ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Linux   | Docker Engine. Use `--user` for bind mounts (above).                                                                                                              |
| macOS   | Docker Desktop, Colima or OrbStack. On Apple silicon the image runs natively as arm64 unless asked for amd64 ([architecture](#architecture)).                     |
| Windows | Docker Desktop with the WSL 2 backend. On a managed machine without Docker, nothing changes: checks launch the local browser, and the render environment says so. |

## Architecture

The tag `<pxsig>-pw<playwright>` is a multi-arch manifest, and Docker runs the variant for the
machine it is on: on Apple silicon (or any arm64 machine) that is the arm64 image, natively. The
arm64 browser draws some pixels differently from the amd64 one CI renders with, slightly: a check
there against baselines approved from CI can read a few entries as changed (colour cells, an SSIM
just under 1) where nothing changed in the code. The render environment records the difference
(`os.arch`, `arm64` against `x64`), so such a check also reports `env-mismatch`, and
`pxsig doctor` names the fix.

To render as CI does, run the amd64 variant, emulated (slower):

```bash
pxsig browser start --platform linux/amd64        # mode (ii)
docker run --platform linux/amd64 …                # mode (i)
```

or set `"capture": { "browserPlatform": "linux/amd64" }` in the project's config, so
`pxsig browser start` always does. Nothing changes unless you opt in.

Docker keeps one local copy of an image per digest. With the arm64 copy of a pinned image already
pulled, `docker run --platform linux/amd64` stops with exit 125 (`cannot overwrite digest`)
instead of replacing it; `pxsig browser start` then names the fix, `docker image rm <image>`,
after which the next start pulls the amd64 copy.

`pxsig browser start`, `stop` and `status` are the only commands that start `docker`
([platforms.md](platforms.md#programs-pxsig-starts)). `start`, and `stop` or `status` when a
browser is recorded in `browser.json`, run `docker version` before any other docker command:
without the docker CLI, or with its daemon stopped, they exit 2 with a setup error, and nothing
else in pxsig changes. With no browser recorded, `stop` and `status` start nothing and exit 0.

`pxsig doctor` warns (`image-mismatch`) when, inside the image, the Playwright that resolves or the
pxsig the project pins is not the one the image is built for.
