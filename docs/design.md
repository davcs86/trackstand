# trackstand: design

Date: 2026-12-16. The code cites this document as "design § n".

These are sections 1 to 9 of the design the app was built from. Its other sections are not in this repository. "kit § n"
points into the
[design of the kit's offline shell and outbox](https://github.com/davcs86/homelab-tenant-kit/blob/main/docs/superpowers/specs/2026-12-15-offline-shell-and-outbox-design.md).
What the owner changed later is written where it applies, with its date.

## 1. Tenant shape

`tenantkit.yaml`: `name: trackstand`, `repository: github.com/davcs86/trackstand` (a new repository the owner creates),
`parts: [api, ui]`, `store: sqlite`, `identity: [local, sso]`, `acl: {resource_grants: false}`, `external_accounts:
provision`, `exposure: public`, `ui: {offline: true, public_paths: [/share]}`, `sessions: {ttl: 720h, sliding: true}`,
and entries of the kit in which the app makes no choice of its own: its version, the image registry, `service_auth:
token` and no screen for access tokens. No MCP part.

`AUTH_MODE` is `local` (passwords), `oidc` (single sign-on) or `both`: the setting `auth_mode` of the manifest, `both`
unless it is set. The tests in a browser leave it unset too, and sign in at a stand-in for the provider.

Roles (`api/acl/roles.yaml`, and the manifest's `roles`): `rider` (`ride:read`, `ride:write`, `profile:write`,
`share:write`) and `admin` (the kit's user permissions). An admin administers accounts and cannot read rides. Each says
what it allows in one line, on Roles and where it is given: "Records and shares their own rides, and sees nobody else’s"
and "Manages people and sees nobody’s rides". Every ride, profile and share row carries its `user_id`, and every handler
filters by the caller's: ownership is a column check in the handler, tested per RPC, not a grant.

Account lists the devices a person is signed in on and signs one, or all the others, out: the kit's own list (owner,
2026-12-24).

## 2. Data

Server (SQLite, tenant migration stream):

- `rides`: `id` (the phone makes it: 16 random bytes, base64url), `user_id`, `kind` (`static` | `route`), `name`,
  `started_at`, `ended_at`, `status` (`recording` | `finished`), the settings the ride was recorded under (wheel
  circumference, zone bounds), `chunk_count` (from `FinishRide`), `finish_known_at` (when the server learned that the
  ride finished, § 9), `created_at`, and the summary written at finish (§ 6): distance, elapsed and moving time as
  columns, for the totals, and all of it as one protobuf message.
- `ride_chunks`: `(ride_id, seq)`, `first_t`, `last_t`, `sample_count`, `payload` (the chunk's samples as protobuf,
  zstd-compressed), `content_hash` (SHA-256 of the samples: a chunk sent again with the same content succeeds). One
  chunk is 60 s of samples. A 3 h ride is 180 rows, a few hundred KB.
- `profiles`: one row per user: units, wheel circumference (mm), maximum heart rate and the five zone bounds, cue
  rules (§ 5), dashboard layouts (§ 8) and the privacy settings (§ 9), as one validated protobuf message with
  `updated_at`.
- `shares`: `id`, `ride_id`, `user_id`, `token_hash` (SHA-256), `with_location`, `created_at`, `expires_at`,
  `revoked_at`; and `live`: `ride_id`, `updated_at`, the latest snapshot (§ 9).

A sample (1 per second): `t`, and where known `lat`, `lon`, `alt`, `accuracy`, `speed`, `distance` (cumulative),
`hr`, `cadence`, `power`, plus a `gap` flag on the first sample after a pause or a suspension.

Phone (the kit's local store, per user): `rides`; `samples` (the log of each ride not yet uploaded, keyed by the ride
and the sample's own number; `seq` is set once the sample is sealed into a chunk); `profile`; `shares` (the links of a
ride by their id, never the token); and the kit's outbox.

Growth: about 150–250 KB per ride-hour compressed. A rider with 150 hours a year adds under 40 MB a year.

## 3. Recording

The ride screen (`(offline)/ride`) is a state machine persisted on every change: `idle` → `recording` ⇄ `paused` →
`finished`. Pause is a button; on route rides it is also automatic below 1 km/h for 5 s (a profile switch).

- **Pause and Finish** (owner, 2026-12-24). Pause, and Resume in its place, is the filled button; Finish beside it is
  outlined. Finish asks first: "Finish this ride?", with the distance and the ride time so far, "Finish" and "Keep
  riding". The recording goes on until the answer.
- **A paused ride looks different** (owner, 2026-12-24). The title is "Paused", a line says "Paused since 10:42. Nothing
  is recorded." or, for the automatic pause, "Paused. Goes on when you move.", the tiles are grey, and speed, heart rate,
  cadence and power show a dash. The ride time and the clock go on; everything else stands still. A rider who rides on
  in a pause made by hand reads and hears "You are moving. Resume?"
- **Tick.** Once a second the recorder merges the newest value of each source into a sample and appends it to
  `samples`. Every 60 s, in one `store.write` (kit § 4), it seals those samples into a chunk and enqueues
  `AppendRideChunk`. Starting enqueues `CreateRide`; finishing seals the last partial chunk and enqueues
  `FinishRide`. All three are replay-marked (kit § 5) and carry the ride's id as their outbox `group`; the server
  refuses a chunk whose ride is not the caller's.
- **When an upload is refused.** The three RPCs are also idempotent by their own keys, whatever the idempotency key:
  `CreateRide` for a ride the caller already has succeeds; `AppendRideChunk` for a `(ride, seq)` already stored with the
  same content succeeds; `FinishRide` names the chunk count and is refused (`missing_chunks`) while any `seq` below it
  is absent, leaving the ride `recording`. The phone keeps a ride's sealed chunks until `FinishRide` is applied, then
  keeps only the summary. So a ride whose entries were refused, discarded, stuck or older than the kit's 89 days is
  never a row-by-row clean-up: on "On this phone" (`/rides`) it says "Not uploaded" with two actions, "Send again" and
  "Delete from this phone". "Send again" enqueues `CreateRide`, every sealed chunk and, for a finished ride,
  `FinishRide` afresh, and only then discards the ride's earlier entries: a page closed in between leaves a ride that is
  queued twice, never one that nothing sends. The sync sheet says each refusal in the app's own sentence, also one
  that the validation rules give: "Something in it is not allowed" (owner, 2026-12-25).
- **Settings.** A ride needs the rider's profile (wheel size, zones). The app fetches it at every online start;
  "Start" is refused on a browser that has never fetched it: "Connect once to load your settings." A wrong default
  would make a ride's distance wrong for good, so the rider confirms the wheel size once (owner, 2026-12-24). A static
  ride has no other measure and asks before it starts, on the ride screen: "Wheel 2105 mm (700×25C)" with "Use this" and
  "Change" (common tyres, or a number), saved like every setting, offline too. A route ride starts at once. Begun with no
  confirmed wheel it counts no wheel, a wheel sensor's or a power meter's: speed and distance come from GPS for the whole
  ride, also when the rider confirms the size on the way or the page loads again, and the screen says so by the sensors.
- **Session.** The kit's default session is 12 h; trackstand sets 30 days, sliding, so a rider who uses the app weekly
  is not signed out between rides. A session that still ends mid-ride stops uploads and sharing, never recording. While
  a ride is recording or paused the kit's "Sign in" action is deferred ("Sign in after your ride. It’s saved on this
  phone."), because the sign-in navigates away from the ride. "Start" warns when under 4 h of session remain and offers
  to sign in first.
- **Crash, reload, dead battery.** When the app loads, on whichever page, a ride left open on this phone goes on
  recording by itself if its last second lies less than five minutes from now, and a toast says so: "The page was loaded
  again. Your ride goes on." (owner, 2026-12-24). That happens once for each page load, and only with the ride's lock,
  which one tab at a time can hold: a second tab, a tab that was open all along and a browser without Web Locks take no
  ride by themselves. An older ride, one that its rider had paused, and one whose last second is five minutes or more
  ahead because the phone's clock was set back, are offered on the ride screen: "Resume" or "Finish it now". While the
  clock is behind the ride's last second, the ride time goes on from that second. At most the current second is lost.
  The cues (§ 5) begin with the first tap after the load that is not on Finish, because browsers let no page sound
  before one. Each sensor needs one tap after the load, in every browser (Chrome has no `getDevices`, and the app does
  not ask Bluefy's). The break is recorded as a gap.
- **Screen.** The wake lock is held while a ride is open, paused too, and re-taken whenever the page becomes visible. If
  the page was hidden anyway, the time away is a gap: no interpolation. Distance across the gap is still right on a
  wheel sensor, whose counter is cumulative; on GPS-only rides it is the straight line between the fixes either side,
  marked. After a page load neither is counted, and the screen says so: "Not recorded from 10:42 to 10:44. The time
  counts, the distance does not."
- **No service worker (Bluefy).** The page cannot load without a connection, but once open it records and queues
  offline as above. The start screen says so on such a browser: "Open this screen before you lose signal." If the
  page reloads, crashes or is evicted with no signal, recording stops there: the samples are safe on the phone, and
  the next time the page loads the ride goes on, or is offered to resume or to finish at its last sample, as above. On
  Chrome the same reload resumes offline. (Decided by the owner.)
- **Storage.** Unsynced rides sit in browser storage, which the browser may evict unless it grants the app persistence.
  "On this phone" shows "On this phone only" on such rides, a line above History leads there, and the kit's sync status
  carries the count, also of a finished ride that nothing would send: "1 not sent", and its sheet leads to `/rides`.

## 4. Sensors

A `Sensor` interface per kind with one Web Bluetooth implementation and one scripted fake for tests.

| Kind | GATT service / characteristic | Gives |
|---|---|---|
| Heart rate | `0x180D` / `0x2A37` | bpm (8- or 16-bit by flag) |
| Speed, cadence | `0x1816` / `0x2A5B` | cumulative wheel and/or crank revolutions with event times; either half may be absent (some cadence sensors send the 5-byte crank-only form) |
| Power | `0x1818` / `0x2A63` | instantaneous watts; wheel and crank data when the flags say so |

- Several sensors connect at once, each its own device. Rates come from differences of the cumulative counters and
  their 1/1024 s event times, with 16- and 32-bit roll-over handled and a stale value dropped after 3 s without a
  new event (coasting reads 0 cadence, not the last value).
- **Pairing.** "Add sensor" asks for the three services by filter and, when the browser refuses filters (Bluefy),
  retries with the unfiltered picker; a device that offers none of them is refused with a sentence. Rejections that
  are not `Error` objects are handled. Known sensors are remembered per browser (device ids are per browser and
  never leave it).
- **Drop-outs.** On a disconnect the recorder retries with backoff for the rest of the ride, shows the sensor as
  lost on the dashboard, and speaks it (§ 5).
- **Which speed.** Wheel sensor, else a power meter's wheel data, else GPS (route rides only; GPS alone when one began
  with no confirmed wheel size, § 3). A static ride with no
  wheel source records time, cadence, heart rate and power, and shows no speed or distance.
- Distance from wheel revolutions × the profile's circumference; from GPS by great-circle steps between fixes of
  30 m accuracy or better, ignoring jumps a bike cannot make. GPS speed is taken from the fix when supplied (Chrome)
  and computed from positions when not (Bluefy). Ascent from GPS altitude, smoothed, labelled "Approx. ascent"
  (owner, 2026-12-25).

## 5. Audio cues

Speech synthesis in the browser's own voice, with a short tone as the fallback when speech errors. The "Start" tap
speaks "Ride started", which is what lets later cues play without a tap. "Mute cues" is beside the dashboard, whichever
of its pages is shown, and on a phone in the ride's Menu.

Rules, per rider, in the profile, each on or off:

| Rule | Setting | Says |
|---|---|---|
| Distance | every N km or mi | distance, ride time, average speed |
| Time | every N minutes | ride time, distance |
| Heart-rate zone | on change, held 10 s | "Zone 3", or "Below zone 1" |
| Sensor | on loss and return | "Heart rate sensor lost" |
| Readout | every N minutes, chosen metrics | the current speed, heart rate, cadence, power |

Cues queue and never overlap; a cue older than 10 s when its turn comes is dropped. The app cannot lower other
apps' music; that is the browser's.

## 6. History

Server-rendered, under `(app)`: a list of the rider's rides, newest first, with totals per week and month (the newest 8
weeks and 12 months that have a ride); a ride page with the summary, the time in each heart-rate zone, the track (§ 7) and
charts of speed, heart rate, cadence and power over time, drawn on the server as SVG from downsampled chunks; rename and
delete (delete removes the ride, its chunks and its shares, after the design system's confirmation pattern). The zones
(owner, 2026-12-25) are those that the ride was recorded under, with their bounds: "Zone 2 114 to 132 bpm". The sentence
over them says so, with a link to Settings: "From the zones in your settings when you rode. Seconds below zone 1 or
without a heart rate are left out."

Every page writes a moment the same way (owner, 2026-12-24): "09:37" today, "Yesterday 09:37", "22 Dec, 09:37" this
year. One of an earlier year keeps its clock while its day lies at most 30 days back, "31 Dec 2026, 09:37", and is
"22 Nov 2026" beyond (owner, 2026-12-25). The days are those of the calendar in the zone the page uses. A ride has
the rider's own time zone here too; the server does not know it, so without JavaScript the page shows UTC and one line
says so, "Times are in UTC" (owner, 2026-12-24). Weeks and months are counted in UTC, and the totals say so (owner,
2026-12-24): a ride near midnight can count in the period beside the one its date shows.

`FinishRide` computes the summary on the server from the chunks and stores it: distance, elapsed and moving time,
average and maximum of speed, heart rate, cadence and power, ascent, time in each zone, energy (kJ, with power). The
phone computes the same figures live for the dashboard and for rides not yet uploaded. Two implementations (Go and
TypeScript) are unavoidable offline; one shared file of test rides with expected figures holds both to the same
numbers, as the kit does for session tokens.

Offline, `(offline)/rides` lists what the phone holds: rides not yet uploaded and the 20 newest uploaded ones, by their
start.

## 7. The track and the map

Everywhere, a route ride's track is first an SVG line through its fixes, drawn by the server (history, share) or the
phone (ride screen): fitted to the box, start and current or end marks, a scale bar and "N" where the picture has room
for them, north up. That line is the whole picture on the ride screen, offline, without JavaScript, and whenever tiles
do not load.

On a shared ride the circle stands where the visible line begins, and the sentence under the track calls it "the first
point shown" (owner, 2026-12-25): neither says that the ride began there (§ 9). It is drawn from the points that the
page receives for the line, and from nothing else.

On the ride page in history a stretch that was not recorded is a dashed straight line between the fixes either side of
it, drawn and on the map, and the sentence under the track ends with "Dashed line: not recorded." (owner, 2026-12-25).
Fixes at most 30 m apart, a pause on the spot, are joined. The track tile of the dashboard leaves such a stretch out.

On the ride page in history and on the share page, when the browser is online and runs JavaScript, the line is
replaced by the same track on a map: OpenStreetMap's standard tiles through Leaflet (vendored from npm and pinned,
never a CDN). The OpenStreetMap Foundation's tile usage policy, read 2026-12-16, sets the rules:

- Only tiles for what a person is looking at. No prefetch, no "save this area", nothing in the service worker's
  cache: the policy forbids offline use outright, which is why the ride screen has no map.
- "© OpenStreetMap contributors", linked to its copyright page, always visible in a corner of the map.
- The browser must send a `Referer`: these two pages use `Referrer-Policy: strict-origin-when-cross-origin`, which
  sends the site's origin and never the path or query, so a share token cannot leak.
- The browser's own HTTP cache is left alone (no cache-busting).
- The tile URL is a setting, `map_tile_url` (manifest `settings`, default
  `https://tile.openstreetmap.org/{z}/{x}/{y}.png`; empty turns maps off), not a constant in the code.
- The service has no guarantee and may refuse the app without notice. A tile that fails puts the drawn line back,
  with one sentence; nothing else on the page depends on the map.

What a map costs in privacy: the viewer's browser asks the Foundation's servers for the tiles of the area shown, so
they learn the viewer's address and roughly where the ride is. The map is fitted to the visible part of the track
only (§ 9's hidden ends are outside it). The sheet that mints a link says this.

No part of the line, nor one of its marks, lies under the map's zoom buttons (owner, 2026-12-25). The line is fitted
with 16 px at every side. Only when a part of it would lie under the buttons is their strip left free as well: the map
zooms in whole steps, so a line that no longer fits is drawn at half its size. On a shared ride the strip then stays
free while the page is open, so that a line that grows does not jump between the two (call, 2026-12-25).

Tests never call the real tile server (the policy blocks automated clients): tile requests are routed to a stub.

## 8. Dashboard

One to 8 pages of at most 16 tiles, which the rider swipes between or turns with "Previous page" and "Next page". Tile
kinds: speed, average speed, maximum speed, distance, ride time, moving time, clock, heart rate, heart-rate zone,
cadence, power, 3 s power, ascent, track, sensors. Sizes 1×1, 2×1 and 2×2. On a phone the grid has 2 columns, and 4 when
it is turned and the grid is at least 20rem wide; anywhere else it has 4 from a width of its own of 600 px, and 2 below.

"Edit dashboard" adds, removes, resizes and reorders tiles and pages with buttons (no drag-only action). Layouts are
kept per ride kind in the profile; a new rider gets a default for each. A tile whose source is absent shows a dash
and the missing sensor's name, never a stale number. The profile uploads through the outbox: `SaveProfile` names the
server version it was edited from and is refused (`stale_profile`) when the server holds a newer one; the phone then
takes the server's and says "Your settings were changed on another device. Those are shown now." A week-old queued
edit therefore cannot overwrite a newer one. A screen that saves on the phone (the wheel question, "Edit dashboard" for
one ride kind) changes only its own fields, on the profile the phone holds at that moment. If another tab changed those
fields since the screen read them, the save is refused in the same words.

Digits are as large as their tile lets them be on one line (owner, 2026-12-24), up to 48 px in a 1×1 tile, 64 px in a
2×1 and 96 px in a 2×2, with 15 px labels, and high-contrast inside the kit's palette and tokens; the design system's
rules apply, and the ride screens fall under its `(offline)` exception (kit § 7). In the editor a label wraps inside its
tile, which grows with it, and no figure is smaller than 12 px, also with text at 200 %.

## 9. Sharing a ride in progress

- **Mint.** While a ride is recorded or paused (owner, 2026-12-25), online, the rider chooses "Share this ride", with
  or, on a route ride, without location, and gets `https://<host>/share?t=<token>`: 32 random bytes, base64url. The
  server stores only its hash. The link is shown once, with the browser's share sheet or, where there is none, "Copy
  link". A ride has at most 5 live links. `MintShare` carries the ride's creation fields and creates the ride when its
  `CreateRide` is still queued, so minting never waits on the outbox. `ListShares` gives the rider the live links of a
  ride, never a token, so that a link whose answer was lost is on the list too.
- **Revoke.** From the ride screen, one link or, with several, all of them ("Revoke all"). It goes through the outbox
  (replay-marked), so offline it says "Will be revoked when you’re back online"; offline the feed has stopped anyway.
- **Lifetime.** A link ends at revocation, at its expiry, or 15 minutes after the server learns the ride finished,
  whichever is first. The expiry is the rider's privacy setting, 1 to 24 hours after minting (default 24; the server
  refuses more than 24). The finish is learned from `FinishRide`, or from `EndLive`, a direct call the phone makes at finish when
  online. A ride finished offline leaves its link showing the last snapshot and "No signal from the rider since
  HH:MM" until one of the three; nothing new is published in that time. An unknown, expired or revoked token gets
  the same 404.
- **Feed.** While a link is live and the phone is online, the page that holds the ride posts a snapshot every 5 s,
  whichever page of the app it shows (`PublishLive`, not through the outbox: a late snapshot is worthless, so failures
  are dropped). A snapshot holds ride time, distance, the current speed, heart rate, cadence and power, and with
  location the current position. A new link gets one at once, so that a link made in a pause shows the pause. The track
  comes from the ride's uploaded chunks, so it trails by up to a minute. A paused phone goes on sending (owner,
  2026-12-24): the snapshot says that the ride is paused, leaves out speed, heart rate, cadence and power, and its time
  stays that of the last second recorded. The position sent is the newest the ride has, and the server keeps the newest
  it was sent when a snapshot comes without one, so a second without a fix does not move the hidden end to an older
  place.
- **Viewer.** `/share`, one of the tenant's `ui.public_paths` (kit § 9), server-rendered through the anonymous client
  and the public RPC `GetSharedRide`: the figures, the track when shared with location, "updated N seconds ago", and "No
  signal from the rider since HH:MM" above "Last figures" after 30 s without a snapshot. Without JavaScript the times
  are in UTC, and one line says so where there is one (owner, 2026-12-24). When the rider stands still, by hand or by
  the automatic pause, people with the link see it (owner, 2026-12-24): "Paused since HH:MM" above "Last figures", and
  after 30 s without a snapshot "Paused since HH:MM. Last heard from at HH:MM." in place of "No signal". It refreshes
  every 5 s by a small script, and every 15 s by a `<meta>` refresh without JavaScript. Polling, not a held connection:
  cheaper for the server and indifferent to mobile networks. The server caches a ride's downsampled track until its next
  chunk, a new position, its finish, or a change of the two distances.
- **Privacy.** A link shows one ride and nothing else of the rider but their username (the kit has no display name).
  Without location it draws no track and no map. With location the viewer gets the track on a map (§ 7), with both ends
  hidden (decided by the owner, 2026-12-16). The hidden parts never leave the server: the page receives only the visible
  stretch.
  - **Start.** Nothing within the start distance of the ride's first fix is drawn, nor of its first accurate one, at any
    time in the ride, so a loop that comes home is hidden on the way back too.
  - **End.** The line always stops the end distance of path short of the rider, so where the ride ends is never
    shown. The consequence while the ride is live: **the position a viewer sees trails the rider by that distance, or
    by up to twice as much** (500 m is about 90 s at 20 km/h). The speed, heart rate, cadence, power and ride time stay
    current. The same holds while the rider stands still: nothing within the end distance of that place is drawn, and
    the page is not sent where it is (owner, 2026-12-24). Once the ride has finished, nothing within the end distance of
    its last fix is drawn either. The phone may still hold the last minute of the ride then, so the server keeps the
    newest position it was sent, and hides the end round it, until `FinishRide` says that every chunk is there. Before
    that, and without an accurate position (a new link, only rough fixes so far), nothing is drawn at all. A new link
    with location does not start from the position that an earlier one left, unless one is still live. A position
    older than the last chunk counts for nothing. One with the same time may be older or newer, as the ride time of
    an earlier version of the app stood still while a clock that was set back caught up: the end is hidden round both.
  - **The hidden circle** (owner, 2026-12-25). A ride that passes a hidden place again leaves a hole in its line, and
    the hole's middle must not be the place. So the world is divided into fixed squares, and the circle's middle is the
    middle of the square that the place lies in. For a distance r a square is as wide as the largest of 75 m × 2^k that
    is at most 0.6 r, 300 m at 500 m, and the circle has the radius 1.5 r. That hides everything within r of every place
    in the square, and nothing farther than 2 r. The circle tells the square and not the place in it. It is nearly
    always the same, on every ride and every link, live, paused and finished; a place near the line between two squares
    can show both. Nothing is drawn by lot or stored.
    - Rows go by latitude and columns by longitude, as wide as in the middle of the row of the largest square (2400 m,
      for 5000 m), so the squares of all distances nest: a changed distance never cuts a square in two.
    - A ride's fixes are walked in order. The square of the fix before is kept until a fix lies more than 0.05 r outside
      it, so that a rider who stands on a line has one circle. A ride that was more than r/2 away from the start's
      square is in it again as soon as it is within 0.05 r of it, so that a ride that comes home has one circle there.
      Somebody who then stands at that edge may leave the square once more, and stays out.
    - Live, the end of the line steps by some hundred metres when the rider changes squares. The page does not smooth
      it.
  - **The distance** (owner, 2026-12-25). The whole distance less the length of the line is the length of the hidden
    road, and with a map that finds the door. So a link with location gets the length of the lines it draws, live,
    paused and finished: measured on the map from the visible fixes, without the way between one line and the next. The
    page says "The distance is that of the line shown." Without a line there is no distance, and the whole one stands in
    no field of the answer. With both distances at 0 the line is the whole ride; the figure may still differ a little
    from the rider's own, which comes from the wheel sensor. A link with the figures only has the whole distance.
  - **What remains.** What the line tells of a hidden place is the square, about 300 m wide at 500 m, and
    less for somebody who compares many rides in different directions, as each line shows the road by which the rider
    left. A shorter distance gives a smaller square, 150 m at 400 m, and if a place was hidden with several distances,
    the square of the smallest one counts. A place near the line between two squares can show both on different rides,
    which tells that it lies near that line. A second link of the same ride with the figures only shows the whole
    distance to whoever has both.
  - **A recorded live page tells much more than the line.** It takes a program that asks for the page all through the
    ride, and a road map: the current speed and the steps of the line's end are then fitted to the roads. Measured with
    this code at 500 m, in a synthetic town and in the attacker's favour, that finds where the ride starts, and where it
    ends, to between 10 and 20 m after one recorded ride, and to under 10 m after three (medians). The way out for a
    rider is a link with the figures only: it has no position in it. So a live link with the track keeps its current
    figures as they are (owner, 2026-12-25), since without the current speed the places are found as well, and only a
    page with no live figure at all, drawn anew once a minute, would tell clearly less. The sheet says it instead, in a
    paragraph of its own under the choice "Figures and the track on a map": "Someone who records this page during the
    whole ride can work out where you start and end. For a ride from or to home, choose Figures only."
  - A ride shorter than the two distances together shows no track, and one a little longer may show none either. The
    page then says why (owner, 2026-12-25). While there may be a line later: "No part of the track can be shown yet: its
    start and its end are hidden.", or, while the server has nothing to draw from (no part of the ride uploaded, no
    accurate fix, or none sent that is the rider's newest), "No position yet. The track appears once the phone has one."
    Once the ride is complete: "No part of the track can be shown: its start and its end are hidden.", or, if it has no
    accurate fix, "This ride has no track." The answer tells which of the four it is and no more. Only `FinishRide`
    makes a ride complete: before it, a live ride may still get its first fix, and the phone may hold the end of a
    finished one, so both have one of the first two sentences.
  The sheet that mints the link says what a viewer will see. The page sends `noindex` and § 7's `Referrer-Policy`.
- **Privacy settings** (in the rider's profile, under Settings; owner, 2026-12-24: before, they were under Account,
  where a card still leads to them): the start distance and the end distance, each 0 to 5000 m (default 500; 0 turns
  that end's hiding off), and the link expiry in hours, 1 to 24 (default 24). The distances are read when the page is
  drawn, so tightening them applies to links already out; the expiry is fixed when a link is minted.
- **The token is in the query, not the path**, and still works without JavaScript.
- Sharing needs the phone online. Offline, the sheet behind "Share this ride" says so in place of the choice: "Sharing
  needs the phone online." A link that is out can still be revoked there.
