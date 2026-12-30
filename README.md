# trackstand

A self-hosted web app that records bike rides on a phone. It shows speed, distance and track during the ride, keeps past
rides, and can show a ride to others while it happens. It installs from the browser, without an app store.

<img width="280" alt="The Ride screen on a phone during a ride, with large figures and the buttons Pause and Finish" src="https://raw.githubusercontent.com/wiki/davcs86/trackstand/images/ride-recording.png"> <img width="280" alt="A shared ride as others see it, with the figures and the track on a map" src="https://raw.githubusercontent.com/wiki/davcs86/trackstand/images/shared-ride.png">

- Using it: the [guide](https://github.com/davcs86/trackstand/wiki). Its pictures, and the two above, show invented rides.
- Why it works the way it does: the [design](docs/design.md).
- Where it runs and how it is built with AI agents:
  [How this is built](https://github.com/davcs86/homelab-platform/blob/main/docs/how-this-is-built.md).

## The hard parts

- **A ride must survive the phone.** Recording needs no connection. Each second is written to the phone and sent later, and
  sending the same part twice does no harm. If the page crashes and loads again within five minutes, the ride goes on by
  itself, and the time in between is marked as not recorded instead of being guessed.
- **The phone and the server must agree.** Both work out a ride's summary, one in TypeScript and one in Go, because the phone
  has to do it offline. One set of [test rides](testdata/rides) with expected figures holds both to the same numbers.
- **A shared ride must not give away a home.** A link shows one ride, and unless the rider turns it off, the server cuts
  both ends off the track before sending it. That has a limit, which was measured and is [written
  down](docs/design.md#9-sharing-a-ride-in-progress): someone who records the live page for a whole ride can still work out
  where it starts and ends. The app says so before a link is made, and offers a link with the figures only.

## What it doesn't do

- It records only while it is on the screen. A locked phone can pause the recording, and the gap is shown.
- It can't connect heart rate, cadence or power sensors yet. The code that reads their data is there and tested; connecting
  one is not built.
- It doesn't import rides or export them as files.

## How it is put together

| Path | What it is |
|---|---|
| `proto/trackstand/v1/` | The contract between the UI and the API, with who may call each method |
| `api/` | The Go service: rides, summaries, share links, SQLite |
| `ui/` | The SvelteKit app. `ui/src/lib/ride/` is the recorder, which runs on the phone |
| `testdata/rides/` | The rides both summaries are tested against |
| `platform-tenant.yml` | What the app asks of the [platform](https://github.com/davcs86/homelab-platform) it runs on |
| `gen/` | Go code generated from the contract |
| `.agents/` and every file marked `tenantkit: generated` | Written by the [tenant kit](https://github.com/davcs86/homelab-tenant-kit), never edited here |

Sign-in, roles, the offline outbox and the design system come from the kit, at the version in `tenantkit.yaml`. To change the
app, start with [`AGENTS.md`](AGENTS.md).

## Checks

```sh
gofmt -l api gen && go vet ./... && go test -race ./... && go tool tenantkit check && scripts/platform-manifest-test.sh
cd ui && pnpm install --frozen-lockfile && pnpm check && pnpm exec playwright install chromium && pnpm test:e2e
```

## Release

Merging to `main` publishes `ghcr.io/davcs86/trackstand-api` and `ghcr.io/davcs86/trackstand-ui` by commit and deploys nothing.
The owner's private config repository pins their digests and deploys them (the `release` skill in `.agents/skills/`).
