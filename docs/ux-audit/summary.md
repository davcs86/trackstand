trackstand records well and loses rides in ways nobody would expect.

What matters most:

- A ride can be lost without a word. Saving a setting or applying an update stops the recording (TS-67), Sign out deletes the ride from the phone (TS-68), and a second tab can end it (TS-104).
- A pause misleads. The rider sees a live speed over a ride that is not recording (TS-70), and followers read "No signal" when the rider waits at a light (TS-69).
- The map never appears, on a ride or on a shared one (TS-01).
- The ride screen does not suit a handlebar: small figures, controls out of view, a Finish that never asks (TS-02, TS-03, TS-04).
- Saves are lost or told out of sight (TS-10, TS-11, TS-12).
- From the kit: a user who was not added is announced as added once the session has ended (TS-102), and on a phone the actions of a user are off screen (TS-45).

Keep: the card for an unfinished ride, the source named in an empty tile, the privacy sentence before a link is made, the track drawn without a map, and every chart summed up in words.

Not reached: a sign-out in another tab, the installed app beside a browser tab. The seven toasts are the kit’s, five with a simulated answer; the app has none of its own. Sensors and GPS were the repository’s test fakes in a second build. Map tiles were a plain stand-in; real ones were checked once. Broken storage, server failures, held answers and the newer version were made in the browser. Text at 200 % was tried on two dialogs. Real phones, sensors, sunlight, Safari and screen readers were not tried. All data is synthetic.

**Progress.** 130 of the 136 findings are fixed: the first round on kit 1.5.4, the second with the upgrade to kit 1.7.0, the rest after the owner's answers of 2026-12-24 and 2026-12-25 and with the upgrade to kit 1.9.0. Six are open: "Add a sensor" waits until the app can connect sensors (TS-05), and the ride time stands still while the phone's clock is behind (TS-130). The other four came up when the design was compared with the code, and wait for a later update: a gap in the line of a ride in History (TS-132), a mark for the start of a shared line (TS-133), "approximate" at the ascent (TS-134) and the time in each heart-rate zone (TS-135). An independent review of the second round found nine faults, eight of which are fixed. The ninth is rare and older: a setting whose answer was lost can be told as changed on another device.

The pictures under "after" show every screen at 360 and 390 px, and all but the phone's own menus and dialogs at 768 and 1280 px. The points above describe the app as it was before the fixes. The screens that changed after that round were taken again at 390 and 1280 px only; their other pictures are older. Since kit 1.9.0 the sync status stands some 50 px further to the left from 1280 px on: a picture in which nothing else changed was not taken again, and still has the old place.

**Questions for the owner**, all answered on 2026-12-24

- **1a.** The code cites a design document (§ 1 to 9) that is not in this repository. May it be added under docs/? Recommended: yes. Without an answer it stays unknown what it fixes. **Yes: `docs/design.md`.**
- **1b.** May Finish ask, may Pause be the filled button, may the figures grow, and may a paused ride look different (TS-03, TS-04, TS-70)? Recommended: yes. Without an answer they are built: the task is to improve the app, and the document that could forbid it cannot be read here. **Yes.**
- **2.** May a ride go on recording by itself after the page was loaded again (TS-67)? Recommended: yes, when the last second is under five minutes old, and say so; only once a second tab can no longer take a ride over (TS-104). Without an answer /ride asks, as today. **Yes.**
- **3.** May everybody who has the link learn that the rider stands still (TS-69)? Recommended: yes. Without an answer it is not built, and followers read "No signal from the rider", as today. **Yes.**
- **4.** May a Route ride start without a confirmed wheel, and may the ride screen take the confirmation (TS-28)? Recommended: yes to both. Without an answer Start stays refused until Settings has it. **Yes to both.**
- **5.** May Sharing privacy move from Account to Settings (TS-30)? Recommended: yes. Without an answer it stays on Account and is saved in place. **Yes.**
- **6.** May History show dates in the rider’s own time zone while totals stay in UTC (TS-18)? Recommended: yes. Without an answer they stay in UTC and say so. **Yes.**
- **7.** May the dashboard show two columns on a wide window (TS-14)? Recommended: yes, beside sharing and sensors. Without an answer it keeps four and takes the full width of the block. **No: it keeps four.**
- **8.** Does this app take the kit’s list of signed-in devices on Account (TS-101)? Recommended: yes, because a session lasts 30 days. Without an answer only a new password ends a session elsewhere. **Yes.**
