# probe2: the second phone probe

One static page, `index.html`: inline script and style, no build, no network requests. It measures the assumptions A1 to A5
of the trackstand implementation plan on a real phone with real sensors.

## What it records

- Devices connected at once, and notifications per second over the first 60 s of each connection.
- Which picker worked (filtered, then unfiltered on failure) and the names returned.
- For each drop: time from the "Mark" button to `gattserverdisconnected`, time since the last notification, and every
  reconnect attempt (retry after 1, 2, 4, 8, 16, 30 s) with its error and the time to success.
- Raw hex of each `0x2A5B` and `0x2A63` notification for the first 30 s of each connection (so a reconnect starts a new
  30 s window) and the last 10 before each drop. These become the byte vectors of Task 8.
- `visibilitychange` times, notifications received while hidden, and timer gaps over 2.5 s.
- `navigator.bluetooth`, `getDevices` and wake lock availability, and the user agent.

Services: heart rate `0x180D` / `0x2A37`, cycling speed and cadence `0x1816` / `0x2A5B`, cycling power `0x1818` / `0x2A63`.

## Hosting

To be decided by the owner. Any HTTPS origin works; Web Bluetooth needs a secure context.

## Running it (owner)

On each phone (Chrome on Android, Bluefy on iOS):

1. Open the page. On Bluefy tick "Use the unfiltered picker only".
2. Tap "Add sensor" once per sensor: speed, cadence, heart rate, and the power meter if present. Two sensors that both
   advertise `0x1816` are added in two separate taps.
3. Leave the page in front for 60 s with everything connected.
4. Switch one sensor off, pressing "Mark" at that moment; switch it on again and watch it reconnect.
5. Hide the page (lock the screen or switch apps) for about 2 minutes, then return.
6. Tap "Copy results" and paste the JSON into the pull request or an issue. If the clipboard is refused, the JSON is
   selected in the text box; copy it by hand.

Any assumption the results contradict goes to a design section 4 change before Task 11.

## Results

| Phone | Browser and version | Date | Result JSON |
|---|---|---|---|
| (placeholder) | (placeholder) | (placeholder) | (paste or link) |

```json
(paste the JSON here)
```
