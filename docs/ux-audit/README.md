# trackstand: UX/UI audit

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

## Tracker

| Severity | open | fixed | kit | deferred | rejected | total |
|---|---|---|---|---|---|---|
| critical | 0 | 8 | 0 | 0 | 0 | 8 |
| major | 1 | 41 | 0 | 0 | 0 | 42 |
| minor | 0 | 72 | 0 | 0 | 0 | 72 |
| polish | 0 | 15 | 0 | 0 | 0 | 15 |

## Consolidated: one cause, several screens

| Finding | Owner | Screens | Same cause as |
|---|---|---|---|
| [TS-01](README.md#ts-01) The map never shows: every route ride is a line on an empty box | tenant | 8 | - |
| [TS-02](README.md#ts-02) During a ride Pause and Finish are often below the screen: always in landscape, and in portrait on a route | tenant | 12 | KIT-58 |
| [TS-03](README.md#ts-03) The figures are too small to read at arm’s length, and a larger tile is not larger | tenant | 10 | - |
| [TS-04](README.md#ts-04) One tap on Finish ends the ride for good, and it is the loudest button beside Pause | tenant | 14 | - |
| [TS-05](README.md#ts-05) The default kind of ride records nothing but time, and nothing says so before Start | tenant | 4 | - |
| [TS-06](README.md#ts-06) History is wider than a phone | tenant | 3 | - |
| [TS-07](README.md#ts-07) On a phone the ride screen is two taps away, behind the only tab | tenant | 7 | KIT-24 |
| [TS-08](README.md#ts-08) Home is an empty page | tenant | 2 | KIT-23 |
| [TS-09](README.md#ts-09) An administrator is offered four screens they cannot use | tenant | 4 | - |
| [TS-10](README.md#ts-10) Saving one part of Settings throws away what was typed in the others | tenant | 7 | - |
| [TS-12](README.md#ts-12) A write that cannot reach the API replaces the page and loses what was typed | tenant | 3 | - |
| [TS-14](README.md#ts-14) On a wide screen the ride pages stretch and the titles stand away from their content | tenant | 16 | KIT-06 |
| [TS-15](README.md#ts-15) Sharing is louder than the ride it belongs to | tenant | 8 | - |
| [TS-18](README.md#ts-18) The same ride has three date formats and two names | tenant | 9 | - |
| [TS-19](README.md#ts-19) On this phone repeats History, without names and without links | tenant | 5 | - |
| [TS-20](README.md#ts-20) Delete from this phone does not fit its button | tenant | 2 | KIT-07 |
| [TS-21](README.md#ts-21) History has two titles of one size, and its totals come after twenty rides | tenant | 3 | - |
| [TS-22](README.md#ts-22) Renaming a ride is a form that is always open, in the middle of the page | tenant | 6 | - |
| [TS-26](README.md#ts-26) The summary and the charts give different figures for one ride | tenant | 3 | - |
| [TS-27](README.md#ts-27) Start and end are marked in two ways | tenant | 3 | - |
| [TS-29](README.md#ts-29) Refused settings do not say which field is meant | tenant | 4 | - |
| [TS-30](README.md#ts-30) Sharing privacy is on Account, and its answer is off the screen | tenant | 5 | - |
| [TS-31](README.md#ts-31) Cue settings show intervals for cues that are off | tenant | 3 | - |
| [TS-33](README.md#ts-33) Nothing shows which dashboard is being edited | tenant | 3 | - |
| [TS-36](README.md#ts-36) It says "Recording as riley" when nothing is recording | tenant | 9 | - |
| [TS-38](README.md#ts-38) The app’s own navigation entries have no icon | tenant | 7 | KIT-05 |
| [TS-40](README.md#ts-40) The age on the shared page counts seconds in lower case | tenant | 5 | - |
| [TS-42](README.md#ts-42) Apostrophes are straight | tenant | 3 | - |
| [TS-43](README.md#ts-43) On a phone the question before signing out is hidden behind the More sheet | kit | 1 | KIT-51 |
| [TS-44](README.md#ts-44) On a phone a refused Disable looks as if nothing happened | kit | 2 | KIT-33 |
| [TS-45](README.md#ts-45) On a phone no action of a user row is on screen | kit | 9 | KIT-01 |
| [TS-46](README.md#ts-46) Missing, refused and unreachable pages are bare text without a way back | kit | 8 | KIT-03 |
| [TS-47](README.md#ts-47) When storage fails, two alerts give two different causes | kit | 4 | KIT-52 |
| [TS-48](README.md#ts-48) The current page is not marked in the light side navigation | kit | 8 | KIT-04 |
| [TS-49](README.md#ts-49) Account and the administration pages do not use the page widths of the design | kit | 4 | KIT-06 |
| [TS-50](README.md#ts-50) The links in the error summary are 18 px high | kit | 4 | KIT-09 |
| [TS-51](README.md#ts-51) The button of the sign-out question is wider than its dialog | kit | 2 | KIT-07 |
| [TS-52](README.md#ts-52) The sync status sits on top of the page’s own button | kit | 5 | KIT-53 |
| [TS-53](README.md#ts-53) The sync status opens a sheet over an empty page | kit | 6 | KIT-54 |
| [TS-54](README.md#ts-54) The sync sheet counts parts of a ride and warns without advice | kit | 4 | KIT-59 |
| [TS-55](README.md#ts-55) Two filled buttons in the sync sheet | kit | 1 | KIT-28 |
| [TS-56](README.md#ts-56) "Sign in to sync" moves the ride down during a recording | kit | 1 | KIT-55 |
| [TS-57](README.md#ts-57) The offline pages are bare | kit | 4 | KIT-56 |
| [TS-58](README.md#ts-58) Sign in words its refusals unlike the design | kit | 3 | KIT-11 |
| [TS-59](README.md#ts-59) Blank fields on Sign in are refused by the browser | kit | 1 | KIT-48 |
| [TS-60](README.md#ts-60) Sign in clears the password when the connection was the problem | kit | 2 | KIT-49 |
| [TS-61](README.md#ts-61) Change password does not say which password is wrong | kit | 2 | KIT-36 |
| [TS-62](README.md#ts-62) Refusals that belong to a field stand at the top of the form | kit | 2 | KIT-35 |
| [TS-63](README.md#ts-63) Change single sign-on does not fit its button | kit | 2 | KIT-07 |
| [TS-64](README.md#ts-64) A failed save on the Add user page is told in a toast that leaves | kit | 1 | KIT-38 |
| [TS-65](README.md#ts-65) Account offers to link single sign-on right after linking it | kit | 1 | KIT-41 |
| [TS-66](README.md#ts-66) Toasts differ in their full stop, their height and what they name | kit | 6 | KIT-40 |
| [TS-67](README.md#ts-67) A page load during a ride stops the recording, and nothing says so | tenant | 4 | KIT-57 |
| [TS-71](README.md#ts-71) Without a connection, a tap on History during a ride ends on "500 Internal Error" | tenant | 1 | KIT-03 |
| [TS-72](README.md#ts-72) A second tap on Save or Delete gets an answer that is not true | tenant | 2 | KIT-61 |
| [TS-74](README.md#ts-74) The shared page says "Try again in a moment." and has no button for it | tenant | 1 | KIT-03 |
| [TS-75](README.md#ts-75) Update ready reloads the page in the middle of a ride | kit | 2 | KIT-57 |
| [TS-76](README.md#ts-76) A second tap on Create user sends the form again | kit | 3 | KIT-61 |
| [TS-77](README.md#ts-77) On a phone in landscape a failed Add user is told out of sight | kit | 1 | KIT-64 |
| [TS-78](README.md#ts-78) At 200 % text a long name pushes a dialog out of its own box | kit | 2 | KIT-42 |
| [TS-79](README.md#ts-79) The error summary is drawn unlike the design | kit | 4 | KIT-10 |
| [TS-80](README.md#ts-80) Actions change their name between the button and the form | kit | 8 | KIT-12 |
| [TS-81](README.md#ts-81) The sheet title and the Close button are not on one line | kit | 20 | KIT-13 |
| [TS-82](README.md#ts-82) Page titles sit at different heights | kit | 13 | KIT-15 |
| [TS-83](README.md#ts-83) The space under the page header is twice the rhythm | kit | 13 | KIT-16 |
| [TS-84](README.md#ts-84) A user with no role shows an empty cell | kit | 9 | KIT-17 |
| [TS-85](README.md#ts-85) Roles nests cards inside a table, and the names do not line up | kit | 1 | KIT-19 |
| [TS-86](README.md#ts-86) Two styles of label for one kind of group | kit | 3 | KIT-20 |
| [TS-87](README.md#ts-87) Reset password lays its buttons out unlike other sheets | kit | 2 | KIT-21 |
| [TS-88](README.md#ts-88) Add user checks one field at a time | kit | 1 | KIT-22 |
| [TS-89](README.md#ts-89) The pages of the app come after the ones of the kit | kit | 5 | KIT-25 |
| [TS-90](README.md#ts-90) On a phone no tab is marked as the current one | kit | 6 | KIT-31 |
| [TS-91](README.md#ts-91) Nothing says what a role allows where it is given | kit | 5 | KIT-32 |
| [TS-92](README.md#ts-92) Several outcomes are not told, or not like the rest | kit | 2 | KIT-34 |
| [TS-93](README.md#ts-93) One thing has several names | kit | 7 | KIT-37 |
| [TS-94](README.md#ts-94) A field says its rule twice when it is broken | kit | 2 | KIT-43 |
| [TS-95](README.md#ts-95) Buttons change sides between dialogs and sheets | kit | 3 | KIT-45 |
| [TS-96](README.md#ts-96) Words from the code on people’s screens | kit | 3 | KIT-46 |
| [TS-97](README.md#ts-97) A refusal kept in the sync sheet is shown as a code | kit | 1 | KIT-47 |
| [TS-98](README.md#ts-98) The installed app, opened without a connection, starts one tap away from the ride | kit | 1 | KIT-60 |
| [TS-99](README.md#ts-99) Refused forms have no summary | kit | 4 | KIT-50 |
| [TS-100](README.md#ts-100) From 768 px a toast is centred on the window, not on the page | kit | 6 | KIT-62 |
| [TS-101](README.md#ts-101) Account does not show where the person is signed in | kit | 1 | KIT-63 |
| [TS-102](README.md#ts-102) After the session has ended, a user who was not added is announced as added | kit | 1 | KIT-66 |
| [TS-103](README.md#ts-103) A save whose answer was lost is told as not saved | kit | 2 | KIT-67 |
| [TS-112](README.md#ts-112) With 200 % text, Account and the share sheet are too wide, and the map’s attribution lies on its zoom buttons | tenant | 4 | - |
| [TS-115](README.md#ts-115) Two accessibility tests of the ride screens need two thirds of their time | tenant | 4 | - |
| [TS-116](README.md#ts-116) A tab that was open undoes a tightened Sharing privacy | tenant | 3 | - |
| [TS-125](README.md#ts-125) Without JavaScript a date without a clock has UTC after it | tenant | 3 | - |
| [TS-137](README.md#ts-137) The zoom buttons of the map cover a part of the line | tenant | 3 | - |

## Critical

### TS-01

**The map never shows: every route ride is a line on an empty box** · state · this repository · **fixed**

- **Seen:** The tiles load (6 of 6, 256 px, HTTP 200) and are drawn 0 px wide. Checked once with real OpenStreetMap tiles; the captures use a plain stand-in tile and show the same. The box has lost the class and the position that Leaflet gave it, so the tile credit prints over the legend (in dark it is #333 on near black), the zoom buttons measure 26 by 26 px, and the drawing sticks out of its box. The page then scrolls sideways: a ride by 2 px at 390 px, 17 px at 768 px and 128,024 px at 320 px, the 163 km ride by 31,722 px at 390 px, the share page by 20 px.
- **Why it matters:** A follower who opens a shared ride cannot tell where the rider is, and a rider cannot see which roads were ridden. When the tiles fail, the drawn fallback is a better page than this one.
- **Fix:** Leave the Leaflet element its own constant class. Put the frame, the ratio and the hiding on a wrapper with "relative overflow-hidden", and set max-width: none on its images. Zoom buttons 44 px. Give the credit a card background with --card-foreground, inside the box. The line gets a token of its own, --map-line, with the same value in both themes: the tiles are light in both, and --primary turns light in dark and would vanish on them.
- **Code:** ui/src/lib/components/TrackMap.svelte:107 (class={phase === ...} rewrites the attribute Leaflet added its classes to), :24 (raw #1d4ed8)
- **Resolution:** Built as written.
- **Screens:** [A ride: route, map and charts](screens/ride-detail/README.md), [A ride: 163 km and a 90-character name](screens/ride-detail-long/README.md), [A ride, imperial units](screens/ride-detail-imperial/README.md), [A ride: not finished](screens/ride-detail-open/README.md), [A shared ride, live with the map](screens/share/README.md), [A shared ride, no signal from the rider](screens/share-silent/README.md), [A shared ride, finished](screens/share-finished/README.md), [A shared ride, the viewer’s own connection drops](screens/share-err-viewer-offline/README.md)

### TS-43

**On a phone the question before signing out is hidden behind the More sheet** · state · kit · **fixed**

- **Seen:** With unsent changes, Sign out in the More sheet opens "Sign out with unsent changes?" underneath that sheet. The screen gets darker and nothing else changes. The dialog has the focus and is at 321 to 523 px, the sheet covers it from 317 px down: both have z-index 50 and the sheet is later in the page. The question can be seen only after closing the sheet.
- **Why it matters:** The person pressed Sign out and nothing answered. They may put the phone down believing that they are signed out, on a device with someone’s rides on it, or press again.
- **Fix:** AlertDialog, its overlay and its content, gets the layer above Sheet and Dialog (z-60; they keep 50), so that a question always stands on what asked it. The sheet stays open under it, and Stay returns the focus to Sign out. DESIGN 2 gets one line with the layers: page, sheet and dialog, question, toast. In trackstand: "Finish your ride first" (TS-68) opens in the same place, above the More sheet.
- **Code:** ui/packages/tenant-kit-ui/src/lib/components/alert-dialog/alert-dialog-content.svelte:15,21; sheet/sheet-content.svelte:9,44; ui/design-system/DESIGN.md
- **Same cause as:** KIT-51
- **Resolution:** Came with tenant kit 1.7.0, whose own tests for it run in this app.
- **Screens:** [Sign out with unsent changes](screens/sign-out-err-unsent/README.md) (phone-390-dark, phone-390-light)

### TS-44

**On a phone a refused Disable looks as if nothing happened** · state · kit · **fixed**

- **Seen:** Disabling the last administrator is refused with a clear sentence 445 px above the screen, and "The app cannot be reached, try again" is 593 px above it (503 px at 768 px wide). The list looks the same as before. At 1280 px both are in view.
- **Why it matters:** Success is a toast at the thumb; a refusal is silent. An administrator goes on believing that an account is disabled.
- **Fix:** With KIT-01 the action is in the open row, so the refusal is an alert in that row, above the buttons, and the row is scrolled into view if it is not. Without JavaScript the page returns with that row open.
- **Code:** ui/packages/tenant-kit-ui/src/lib/screens/UsersScreen.svelte:336
- **Same cause as:** KIT-33
- **Resolution:** Came with tenant kit 1.7.0, whose own tests for it run in this app.
- **Screens:** [Disable refused: the last administrator](screens/admin-users-err-lockout/README.md) (phone-390-dark, phone-390-light), [Disable, the app cannot be reached](screens/admin-users-err-unreachable/README.md) (phone-390-dark, phone-390-light, tablet-768-light)

### TS-45

**On a phone no action of a user row is on screen** · usability · kit · **fixed**

- **Seen:** The table is 588 px wide in 358 px, and at 768 px it still hides 77 px. Roles, Reset password and Disable are to the right of the edge with no sign that it scrolls. Scrolled there, the name of the user is off screen, and a linked user takes a row 273 px high.
- **Why it matters:** An administrator on a phone does not find the actions, or disables a user whose name they cannot see.
- **Fix:** Rows in one card (COMPONENTS 15 already asks for it), one native disclosure per user, so it works without JavaScript. Closed: username 15/600, a muted line with the roles and "Single sign-on" where it applies, a Disabled badge only when disabled. Open: Roles, Reset password, Change single sign-on, Unlink single sign-on and Disable or Enable as a wrapping row of 48 px sm buttons under the name. The same at every width: one more click on a desktop, in exchange for a list that can be read. Roles, passwords and Unlink keep their sheets and dialog, and focus returns to the button in the open row; Disable keeps its toast with Undo. Collapsible gets a row form without border, radius or fill of its own, with a hairline between rows (adds to COMPONENTS 5), so that no card stands in a card.
- **Code:** ui/packages/tenant-kit-ui/src/lib/screens/UsersScreen.svelte
- **Same cause as:** KIT-01
- **Resolution:** Came with tenant kit 1.7.0, whose own tests for it run in this app.
- **Screens:** [Users](screens/admin-users/README.md) (phone-360-light, phone-390-dark, phone-390-light, tablet-768-light), [Toast: user disabled, with Undo](screens/admin-users-toast-disabled/README.md) (phone-390-dark, phone-390-light, tablet-768-light), [Toast: after Undo](screens/admin-users-toast-undone/README.md) (phone-390-dark, phone-390-light, tablet-768-light), [Toast: user added (answer simulated)](screens/admin-users-toast-added/README.md) (phone-390-dark, phone-390-light, tablet-768-light), [Toast: single sign-on unlinked (answer simulated)](screens/admin-users-toast-unlinked/README.md) (phone-390-dark, phone-390-light, tablet-768-light), [Toast: password reset (answer simulated)](screens/admin-users-toast-password/README.md) (phone-390-dark, phone-390-light, tablet-768-light), [Disable refused: the last administrator](screens/admin-users-err-lockout/README.md) (phone-390-dark, phone-390-light, tablet-768-light), [Disable, the app cannot be reached](screens/admin-users-err-unreachable/README.md) (phone-390-dark, phone-390-light, tablet-768-light), [Toast: single sign-on changed (answer simulated)](screens/admin-users-toast-relinked/README.md) (phone-390-dark, phone-390-light, tablet-768-light)

### TS-67

**A page load during a ride stops the recording, and nothing says so** · state · this repository · **fixed**

- **Seen:** Tried with the test sensors. 150 s into a ride, Save on Auto-pause in Settings loads the page. The phone holds 150 samples then, and still 150 a minute later. The page says "Saved." and the header "Synced". Save on Sharing privacy does the same. So does Update ready in the sync sheet: 151 samples, 153 a minute later, and the sync sheet is back without a word about the ride. No question comes before it. Only /ride says "A ride on this phone was not finished" and offers Resume. In a second run Resume was pressed five minutes after a save at 0:02:00. The ride time then reads 0:07:16, over 130 recorded seconds and 1.10 km. A gap counts as time, as a pause does, but nothing says that five minutes were not recorded.
- **Why it matters:** A rider who changes a setting at a light rides on without a recording. The time until they notice is lost, and the page that stopped it says that all is well.
- **Fix:** Send every form that loads the page today in place: the five of Settings, Set from maximum heart rate (TS-10) and Sharing privacy (TS-30). The kit holds Update ready back (TS-75). Behind that, a beforeunload question while $rideActive covers a reload, a closed tab and a typed address; it is let go when $storageLost is set, or the alert’s own Reload would ask too. Safari on an iPhone is known not to show it (not tried here). The ride time stays as it is. After a gap /ride says "Not recorded from 10:02 to 10:07. The time counts, the distance does not." Owner question: once a second tab can no longer take a ride over (TS-104), may a ride go on by itself after a page load, or does it ask as today?
- **Code:** ui/src/lib/ride/session.ts:154 (the recorder lives in the page); ui/src/routes/(app)/settings/+page.svelte:55, :74, :95, :124, :141; ui/src/lib/slots/PrivacySection.svelte:17; ui/src/lib/offline/client.ts (applyUpdate)
- **Same cause as:** KIT-57
- **Resolution:** Built. The browser asks before the page is left, the ride says from when to when nothing was recorded, and an update of the app waits until the ride has finished. After a page load the ride goes on by itself when its last second is under five minutes old, and says so (owner, 2026-12-24). An older ride, and one paused by hand, is still asked about on /ride; so is every ride in a browser that cannot say whether another tab has it.
- **Screens:** [Settings, a card saved during a ride: the recording has stopped](screens/settings-err-ride/README.md), [Account, sharing privacy saved during a ride: the recording has stopped](screens/account-err-ride/README.md), [Sync sheet, after Update ready was pressed during a ride: the recording has stopped](screens/sync-err-ride/README.md), [Ride, one left unfinished](screens/ride-recovered/README.md)

### TS-68

**Sign out during a ride ends the ride without a question and deletes it from the phone** · state · this repository · **fixed**

- **Seen:** After 150 s of a ride with nothing waiting to be sent, Sign out leads to Sign in in 0.1 s. Nothing is asked and nothing is said. The phone’s copy of the ride is deleted, with everything since the last part that was sent. After signing in again /ride knows nothing of it. Tried against the real server as well: of 40 s on the phone the server had 27. History lists that ride for good as "Not finished or not fully uploaded", and its share page says "No signal from the rider". A ride left over after a page load would go the same way, because the sign-out counts only what waits in the outbox (read in the code).
- **Why it matters:** One tap in the list where Ride stands too loses the rest of the ride. What is left on the server cannot be finished any more.
- **Fix:** lib/slots/Layout.svelte asks before sync.signOut, above the More sheet (KIT-51). (1) A ride is open on this page ($rideActive): "Finish your ride first", "This ride is not finished yet. Finish it, then sign out.", with Go to the ride and Cancel. (2) The store holds an open ride from before a page load: the same, with "A ride on this phone was not finished. Finish it, then sign out." If another tab records it, the sentence of TS-104, with Cancel alone. (3) That ride cannot be read, so that Resume and Finish it now fail: "This ride can’t be finished. If you sign out, it is deleted from this phone.", with Delete it and sign out, and Cancel. If the store does not answer, sign out as today; planSignOut then keeps the data.
- **Code:** ui/src/lib/slots/Layout.svelte (onSignOut); ui/src/lib/ride/recorder.ts:336-364; ui/src/lib/offline/sign-out.ts (planSignOut, generated)
- **Resolution:** Built. The question also covers a finished ride that nothing would send. If the phone’s storage does not open, or does not say within 3 s whether a ride is open, Sign out asks: "What is saved on this device can’t be read, so there may be changes that have not been sent to your account yet. They stay on this device.", with Sign out and Stay. Sign out then ends the session, deletes nothing, and what stays opens only after the rider has signed in again. It asks from the first moment that the page runs. Since tenant kit 1.10.0 the kit asks the same question after the same 3 s, but leaves the offline pages open after it: the app goes on removing the identity itself, and keeps its own dialog for that. For a ride that cannot be read, the sentence is split into title and description.
- **Screens:** [Sign out during a ride, with nothing waiting to be sent: what the rider sees](screens/sign-out-err-ride/README.md)

### TS-102

**After the session has ended, a user who was not added is announced as added** · state · kit · **fixed**

- **Seen:** Tried by dropping the cookie while Add user was open: Create user leads to Sign in, and after signing in Users says "User added". No user was stored. The picture is the same toast after a real save; nothing tells the two apart.
- **Why it matters:** The person has it in writing that the account exists.
- **Fix:** A redirect to the path /login, or an error 401, means that nothing was saved. The sheet and every value stay, and the alert says "You've been signed out, so this wasn't saved. Sign in, then save again." with a link Sign in that opens in a new tab. The next Save first asks who is signed in now: a small generated route, GET /api/session, answers with the username (the hooks already answer 401 under /api/ without a session). Nobody: the same alert. The same person: the save goes on. Somebody else: nothing is sent, and the alert says "Someone else is signed in on this device." with Reload, the words that the offline screens have; if the question itself gets no answer, nothing was sent, and the sentence for no connection or a failing server applies; without this check the fix would send one person's entry into another person's account. The package exports saveFailure(result, online): it returns the title, the sentence and whether to offer Sign in, and nothing for a save or a refusal. savedAs, Undo, FormFrame as a page (KIT-38), the helper in the add-screen skill, and the page actions use it, each where it shows its other failures; a failed Undo offers Sign in instead of Try again. happybabytracker and glpbuddy use it in their own helpers in place of their copies of the sentences. DESIGN 8.2 gets the row. Tests: drop the cookie, save, find the sheet open and no toast; sign in as somebody else, save, find nothing sent. Not known: whether a new tab shares the cookie with an installed app on an iPhone. The sentence stays true if it does not; it needs a try on a device.
- **Code:** ui/packages/tenant-kit-ui/src/lib/patterns/drawer.ts:176 (failedSave takes only a string), 192, 263 to 276; go/scaffold/templates/ui/kit/ui/src/routes/(app)/admin/users/+page.svelte.tmpl (send), account/tokens/+page.svelte.tmpl (revoke), account/+page.svelte.tmpl (changePassword); go/scaffold/templates/base/kit/.agents/skills/add-screen/SKILL.md.tmpl:221; ui/design-system/DESIGN.md 8.2; new: go/scaffold/templates/ui/kit/ui/src/routes/api/session/+server.ts.tmpl
- **Same cause as:** KIT-66
- **Resolution:** Came with tenant kit 1.7.0, whose own tests for it run in this app.
- **Screens:** [Toast: user added (answer simulated)](screens/admin-users-toast-added/README.md)

### TS-104

**A second tab offers to finish a ride that the first one still records, and the server then refuses the rest** · state · this repository · **fixed**

- **Seen:** Tried against the real server with two tabs of one browser. 41 s into a ride, /ride in the second tab says "A ride on this phone was not finished" and offers Resume and Finish it now. Finish it now ends the ride on the server, with 0.34 km. The first tab goes on under "Recording" to 2:13 and 1.14 km. The server refuses every part of that (ride_finished), also after Finish in the first tab, and the only sign is "2 not accepted" in the header. History keeps 0:00:40. Resume, tried in a second run, starts a second recorder on the same ride: the two write over each other’s seconds, the server refuses a part (chunk_conflict), and the ride ends as 0.94 km on the server and 0.25 km on the phone. The installed app beside a browser tab was not tried. On this phone, too, knows only the recorder of its own tab: for a ride with a refused part a second tab offers Send again and Delete from this phone while the first one records it (read in the code).
- **Why it matters:** The card calls the ride left behind, so pressing a button looks right. What is ridden after that never reaches the server.
- **Fix:** The page that records or pauses a ride holds a Web Lock for it, as the kit’s outbox does. It lets go when the ride is finished or $storageLost is set, and the browser frees the lock when the page is closed, reloaded or crashes. Start, Resume and Finish it now take the lock first. While another page holds it, /ride says "This ride is being recorded in another tab." and shows none of the three; when the lock is free, the card for an unfinished ride comes back. On this phone asks the same lock, and shows that sentence in place of Send again and Delete from this phone.
- **Code:** ui/src/lib/ride/recorder.ts:336-364 (recoverable, resumeFrom, finishNow); ui/src/lib/ride/session.ts:91, :102, :124 (follow); ui/src/routes/(offline)/ride/+page.svelte:62, :209-224; ui/src/routes/(offline)/rides/+page.svelte:74, :88, :210-226; the pattern: @hom3lab/tenant-kit-ui dist/offline/lock.js:38
- **Resolution:** Built as written, but the lock is the rider’s, not one ride’s: a phone records one ride at a time. A browser without Web Locks has no guard. Send again and Delete on On this phone take the same lock.
- **Screens:** [Ride, opened in a second tab while the first one records](screens/ride-err-second-tab/README.md)

## Major

### TS-02

**During a ride Pause and Finish are often below the screen: always in landscape, and in portrait on a route** · layout · this repository · **fixed**

- **Seen:** In landscape, 844 by 390, the side navigation takes 225 px and the header with the title the first 150 px. One row of tiles fits, the second is cut, and Pause and Finish start 454 px down on a trainer ride and 605 px on a route. In the narrow tiles "31.1 km/h" and "147 bpm" break over two lines. In portrait the tab bar covers them: on the page with the track at 390 px they start at 828 px of 775, with missing sensors 31 of their 48 px show. At 360 px a route shows 8 px of them, the other two pages nothing. At 320 px they are out of view on a trainer ride too (602 px of 571).
- **Why it matters:** Landscape on a handlebar is a normal way to use this screen, and a rider cannot scroll to Pause with one hand on the bar.
- **Fix:** On /ride, while $rideActive and the window is under 768 px wide or 500 px high, lib/slots/Layout.svelte sets the kit’s `bare` (KIT-58). The screen then has three parts. (1) One line of 48 px: "Recording" or "Paused" as the h1, the ride time, the sync status as a 48 px icon button with its words for a screen reader, and Menu. The button opens the sync sheet (KIT-54), which starts with "Sign in after your ride. It’s saved on this phone." once the session has ended (KIT-55); the slot hands `sync` to the page through a Svelte context. (2) The tiles, the only part that scrolls: rows of at least 88 px that fill the height, four columns sideways, two upright. Paging is the swipe and two 48 px icon buttons with "1 of 2" between them. (3) Pause and Finish, 56 px, in a bar that stays, or in a column at the right in landscape. Menu opens a sheet with Mute cues, Share this ride, the sensors, and History, On this phone and Settings under "The ride goes on"; on those pages the shell is back, and Ride leads back (TS-07).
- **Code:** ui/src/lib/slots/Layout.svelte (AppShell); ui/src/routes/(offline)/ride/+page.svelte:165-204; ui/src/lib/ride/dashboard/Dashboard.svelte:36-74
- **Same cause as:** KIT-58
- **Resolution:** Built. Held sideways, a phone always shows four columns; on a window 568 px wide the ride time is then about 16 px high.
- **Screens:** [Ride, recording on a trainer: first screen](screens/ride-static/README.md) (landscape-844-light, reflow-320-light), [Ride, recording on a trainer: scrolled to the end](screens/ride-static-end/README.md) (landscape-844-light), [Ride, recording on a trainer: whole page](screens/ride-static-full/README.md) (landscape-844-light), [Ride, recording a route: page 1](screens/ride-route/README.md) (landscape-844-light, phone-360-light), [Ride, recording a route: page 2, the track](screens/ride-route-track/README.md) (landscape-844-light, phone-360-light, phone-390-dark, phone-390-light), [Ride, paused](screens/ride-paused/README.md) (landscape-844-light), [Ride, paused by hand, ten minutes later with the sensors still sending](screens/ride-paused-moving/README.md) (landscape-844-light), [Ride, recording a route with no sensor and location refused](screens/ride-missing/README.md) (landscape-844-light, phone-360-light, phone-390-dark, phone-390-light), [Ride, recording with no connection](screens/ride-offline/README.md) (landscape-844-light), [Ride, sharing: what the link shows](screens/ride-share/README.md) (landscape-844-light), [Ride, sharing: the link, shown once](screens/ride-share-link/README.md) (landscape-844-light), [Ride, recording on a trainer with no sensor](screens/ride-static-bare/README.md) (landscape-844-light)

### TS-03

**The figures are too small to read at arm’s length, and a larger tile is not larger** · hierarchy · this repository · **fixed**

- **Seen:** Every value is 30 px, the size of the page title, and every label 13.5 px, whatever the tile. The Speed tile set to 2×2 is one full-width row on a phone and a box of 508 by 199 px at 1280, with the same 30 px text in its corner. The unit has the same size and weight as the number.
- **Why it matters:** The one job of this screen is a glance while moving, in sunlight. The size a rider chooses in the editor changes the box and not what can be read.
- **Fix:** The unit moves up beside the label ("Speed, km/h"). The number fits its tile on one line, by a container query and its own length, in tabular figures: about 40 px in 1×1 at 390 px for "0:10:41" (31 px at 320 px), up to 64 px in 2×1 and up to 96 px in 2×2. Words such as "Below zone 1" take half of that and may use two lines. Labels 15 px. Taller tiles push the controls down, so this lands together with the fixed bar of TS-02. Owner question (1b in the summary): may the figures grow? Without an answer this is built.
- **Code:** ui/src/lib/ride/dashboard/Dashboard.svelte:46-52 (--font-size-title for every tile)
- **Resolution:** Built as written, on tenant kit 1.7.0.
- **Screens:** [Ride, recording on a trainer: first screen](screens/ride-static/README.md), [Ride, recording on a trainer: whole page](screens/ride-static-full/README.md), [Ride, recording a route: page 1](screens/ride-route/README.md), [Ride, recording a route: page 2, the track](screens/ride-route-track/README.md), [Ride, paused](screens/ride-paused/README.md), [Ride, recording a route with no sensor and location refused](screens/ride-missing/README.md), [Ride, recording with no connection](screens/ride-offline/README.md), [Ride, recording on a trainer with no sensor](screens/ride-static-bare/README.md), [Ride, the session ended during a recording](screens/ride-err-sign-in/README.md), [Ride, paused by hand, ten minutes later with the sensors still sending](screens/ride-paused-moving/README.md)

### TS-04

**One tap on Finish ends the ride for good, and it is the loudest button beside Pause** · usability · this repository · **fixed**

- **Seen:** Finish is the filled button, 8 px from Pause and of the same size. It ends the ride at once: no question, no Undo, and the screen goes back to "Kind of ride". A finished ride cannot be resumed. A second tap, 250 ms after the first, lands on Edit dashboard at 390 and 360 px and opens it. A second tap on Pause lands on Resume, and the ride goes on.
- **Why it matters:** Stopping at a light means aiming for Pause with a thumb or a glove. A miss ends the recording, and the rest of the ride is not recorded unless the rider looks. DESIGN 4.5: an irreversible action reveals a confirm.
- **Fix:** Pause and Finish keep fixed places, 16 px apart; Resume takes the place of Pause. Pause is the filled button and Finish the outline one. Finish always asks: "Finish this ride?" with the distance and the ride time, Finish and Keep riding. The recording goes on while it asks, and it needs no connection. For 0.7 s after a change of state the buttons take no tap. Finish does not wait for a pause to appear: a route pauses by itself at a light, and the button would turn up under the thumb. Owner question (1b in the summary): may Finish ask, and may Pause be the filled button? Without an answer this is built.
- **Code:** ui/src/routes/(offline)/ride/+page.svelte:197-204; ui/src/lib/ride/recorder.ts:330
- **Resolution:** Built as written.
- **Screens:** [Ride, recording on a trainer: first screen](screens/ride-static/README.md), [Ride, recording on a trainer: scrolled to the end](screens/ride-static-end/README.md), [Ride, recording on a trainer: whole page](screens/ride-static-full/README.md), [Ride, recording a route: page 1](screens/ride-route/README.md), [Ride, recording a route: page 2, the track](screens/ride-route-track/README.md), [Ride, paused](screens/ride-paused/README.md), [Ride, recording a route with no sensor and location refused](screens/ride-missing/README.md), [Ride, recording with no connection](screens/ride-offline/README.md), [Ride, sharing: what the link shows](screens/ride-share/README.md), [Ride, sharing: the link, shown once](screens/ride-share-link/README.md), [Ride, sharing: a live link](screens/ride-share-live/README.md), [Ride, recording on a trainer with no sensor](screens/ride-static-bare/README.md), [Ride, the session ended during a recording](screens/ride-err-sign-in/README.md), [Ride, paused by hand, ten minutes later with the sensors still sending](screens/ride-paused-moving/README.md)

### TS-05

**The default kind of ride records nothing but time, and nothing says so before Start** · state · this repository · **open**

- **Seen:** "Static" is chosen by default and described as "speed and distance from the wheel sensor". Below it stands "No sensors yet" with no way to add one: the list of sensors in the shipped build is always empty. Started like this, five of the six tiles read as a dash for the whole ride.
- **Why it matters:** A new rider does what the screen proposes and gets an hour without a speed, a distance or a heart rate.
- **Fix:** Until a sensor can be connected, select Route by default and say on Static, before Start: "No sensor connected: this ride records its time only." When sensors arrive, "No sensors yet" needs its Add a sensor button.
- **Code:** ui/src/lib/ride/sensors/registry.ts:1-3 (empty until Task 11); ui/src/routes/(offline)/ride/+page.svelte:255-277
- **Resolution:** The finished ride is shown (first round). Open: "Add a sensor" waits until the app can connect sensors.
- **Screens:** [Ride, before the start](screens/ride-ready/README.md), [Ride, a new rider (no wheel size)](screens/ride-ready-new/README.md), [Ride, the session ends within four hours](screens/ride-err-session-short/README.md), [Ride, recording on a trainer with no sensor](screens/ride-static-bare/README.md)

### TS-06

**History is wider than a phone** · layout · this repository · **fixed**

- **Seen:** The ride cards and both tables end 8 px past the right edge at 390, 38 px at 360 and 78 px at 320, and the whole page scrolls sideways. The totals tables set the width: their cells do not shrink, and the column takes their width.
- **Why it matters:** The right border and the end of long lines are cut off on the page people open most after a ride. DESIGN 2: no horizontal scroll.
- **Fix:** minmax(0, 1fr) for the one-column grid, and a table that fits a phone: "Week 52", "1", "42.2 km", "1:38:58", without the word "rides" in cells under a Rides heading.
- **Code:** ui/src/routes/(app)/history/+page.svelte:28, :67-86
- **Resolution:** Built as written.
- **Screens:** [History](screens/history/README.md) (phone-360-light, phone-390-dark, phone-390-light, reflow-320-light), [History, older rides](screens/history-older/README.md) (phone-360-light, phone-390-dark, phone-390-light), [History, just after a ride is deleted](screens/history-deleted/README.md) (phone-390-dark, phone-390-light)

### TS-07

**On a phone the ride screen is two taps away, behind the only tab** · usability · this repository · **fixed**

- **Seen:** The bar at the bottom holds one entry, More, centred. Ride is the second row of the sheet it opens, after Account. The bar takes 69 px on every screen and offers nothing else.
- **Why it matters:** Starting a ride is what people open the app for, often in gloves by the road. DESIGN 3.1 has room for three primary entries.
- **Fix:** nav.ts is typed NavEntry[] and marks Ride, History and Settings as primary, each with an icon (TS-38). On this phone is not a tab: History leads to it (TS-19), and so does the sync sheet once it can take a link from the app. It stays in nav.ts, because "You are offline" takes its links from there. The order of the other entries is the kit’s (KIT-25).
- **Code:** ui/src/lib/nav.ts:2-7 (type without primary or icon)
- **Same cause as:** KIT-24
- **Resolution:** Built. The sync sheet has no link to On this phone: the kit’s sheet takes no link from the app yet.
- **Screens:** [Home](screens/home/README.md) (phone-360-light, phone-390-dark, phone-390-light), [Ride, before the start](screens/ride-ready/README.md) (phone-360-light, phone-390-dark, phone-390-light), [History](screens/history/README.md) (phone-360-light, phone-390-dark, phone-390-light, reflow-320-light), [On this phone](screens/rides/README.md) (phone-360-light, phone-390-dark, phone-390-light), [Settings](screens/settings/README.md) (phone-360-light, phone-390-dark, phone-390-light, reflow-320-light), [Account](screens/account/README.md) (phone-360-light, phone-390-dark, phone-390-light), [More sheet](screens/more-sheet/README.md)

### TS-08

**Home is an empty page** · usability · this repository · **fixed**

- **Seen:** After signing in, the page says "trackstand" as the app name and again as its title, then "Signed in as riley". There is no button, link or figure on it at any width.
- **Why it matters:** It is the first screen after every sign-in, and it answers neither "start a ride" nor "how was my last ride".
- **Fix:** "/" is no page of its own: it sends a rider to /ride, somebody who only administers to /admin/users, and anybody else to /account. The ride screen already shows a ride that is still open. This needs the server, so it does not help an app opened without a connection: that is TS-98.
- **Code:** ui/src/routes/(app)/+page.svelte:10
- **Same cause as:** KIT-23
- **Resolution:** Built: home leads a rider to Ride and an administrator to Users.
- **Screens:** [Home](screens/home/README.md), [Home, administrator](screens/home-admin/README.md)

### TS-09

**An administrator is offered four screens they cannot use** · usability · this repository · **fixed**

- **Seen:** Ride, History, On this phone and Settings are in the administrator’s navigation. History answers "403 You do not have access to this". Ride says "Recording as morgan" and "Connect once to load your settings.", which stays there however often they connect.
- **Why it matters:** Four of nine entries are dead ends, and one gives an instruction that cannot work. DESIGN 3.1: an entry only some roles may use is left out for the others.
- **Fix:** Say in nav.ts which permission an entry needs. From the kit's next release both generated layouts leave out the entries that the person may not use (KIT-25), also without a connection, so the slot needs no filter of its own. "You are offline" is generated, knows nobody and goes on listing Ride to everyone. On /ride a person without the rider role reads "Recording is for riders" with a link to Users.
- **Code:** ui/src/lib/nav.ts; ui/src/lib/slots/Layout.svelte; ui/src/routes/(offline)/ride/+page.svelte:231-234
- **Resolution:** Built. An administrator who does not ride sees only More in the phone’s tab bar, because the kit marks none of its own entries as a tab. Noted for the next kit version.
- **Screens:** [Home, administrator](screens/home-admin/README.md), [More sheet, administrator](screens/more-sheet-admin/README.md), [History, administrator (may not read rides)](screens/forbidden/README.md), [Ride, administrator](screens/ride-admin/README.md)

### TS-10

**Saving one part of Settings throws away what was typed in the others** · usability · this repository · **fixed**

- **Seen:** Settings is five forms with five filled Save buttons. Each Save loads the page again, and that also stops a ride that is being recorded (TS-67). Typing 2200 as wheel size and then saving Auto-pause leaves 2105 in the field, without a word. Saving Spoken cues, 1,850 px down, returns the person to the top of the page, where one line says "Saved." without saying what.
- **Why it matters:** It looks like one form. A rider who fills it from top to bottom and presses the last Save keeps only the last part.
- **Fix:** The cards stay separate. Each is submitted in place (use:enhance), also Set from maximum heart rate, with a small outline Save, and keeps its own answer; {#key data.version} goes. A save is told in a toast that names the card ("Spoken cues saved"), a refusal in the card (TS-29), a failure as TS-12 has it. After a success update({ reset: false }), so that the other cards keep what was typed. After a stale answer update({ reset: false, refreshAll: true }): SvelteKit loads the data again only after a success, and with the old version every further Save is refused until a reload (tried in a scratch build). The card then says "Your settings were changed on another device. Check this card and save again." A field that was changed there shows the new value, the others what was typed. Only the Wheel card confirms the wheel. After a change of units the distance cue is shown converted, unless its field holds something that was not saved.
- **Code:** ui/src/routes/(app)/settings/+page.svelte:54-55, :74, :95, :124, :140-141; ui/src/routes/(app)/settings/+page.server.ts:114-129
- **Resolution:** Built. An answer that comes late moves nobody to another page and overwrites nothing typed since. A failure that is not a refusal still uses the kit’s present words (TS-12).
- **Screens:** [Settings](screens/settings/README.md), [Settings, a section saved](screens/settings-saved/README.md), [Settings, values refused](screens/settings-refused/README.md), [Settings, wheel size out of range](screens/settings-err-wheel/README.md), [Settings, cues refused](screens/settings-err-cues/README.md), [Settings, changed on another device first](screens/settings-err-stale/README.md), [Settings, a card saved during a ride: the recording has stopped](screens/settings-err-ride/README.md)

### TS-11

**After Save in the dashboard editor nothing on the screen says what happened** · state · this repository · **fixed**

- **Seen:** The answer is drawn above the editor and Save is at its end. On a phone "Saved on this phone..." is 1,036 px above the screen, at 1280 px 935 px above. The alert that the save failed is in the same place.
- **Why it matters:** Success and failure look the same: nothing. A rider leaves with a layout that was not kept, or presses Save again.
- **Fix:** Show the result where the eye is: a toast for a save (DESIGN 8.1), and the failure as an alert directly above the Save button.
- **Code:** ui/src/routes/(offline)/dashboard/edit/+page.svelte:102-107, :112
- **Resolution:** Built. A figure also shrinks until it stands on one line, in the editor and on the ride screen.
- **Screens:** [Edit dashboard, just saved](screens/dashboard-edit-saved/README.md), [Edit dashboard, Save refused by the phone’s storage: what the person sees](screens/dashboard-edit-err-storage/README.md)

### TS-12

**A write that cannot reach the API replaces the page and loses what was typed** · state · this repository · **fixed**

- **Seen:** With the API unreachable, Save in Settings, Rename and Delete each end on a page that holds "503" and one sentence. The form, the typed value and the ride are gone. The session check fails before any action runs, so the actions cannot answer. A plain form sent with no connection at all ends on the browser’s own error page, because the service worker handles GET only.
- **Why it matters:** DESIGN 8.2: a failed save keeps the typed values and says why beside the form. The person has to go back and start again.
- **Fix:** A use:enhance callback that keeps the form and shows beside the button what the kit’s saveFailure returns (KIT-66, KIT-67): no connection, a failure on our side, no answer, or signed out. For "no answer" three forms say their own words, because a second try does no harm there. Settings and Sharing privacy: "No answer. This may not be saved. Save again."; these two call the kit’s loadAgain() (KIT-67) themselves, or that Save would be refused as changed on another device; their cards keep what was typed (TS-10). Delete: "No answer. Delete again to be sure."; the dialog stays open and nothing is loaded again, because the page of a deleted ride is a 404 (TS-72 takes that as done). Rename keeps the kit’s words, since the title shows the stored name. No toast is shown for any of them (TS-24). Without JavaScript the 503 page is what is left; KIT-03 gives it a card.
- **Code:** ui/src/hooks.server.ts:24 (generated: the session check throws first); the forms: ui/src/routes/(app)/settings/+page.svelte:55-141, ui/src/lib/slots/PrivacySection.svelte:17, ui/src/routes/(app)/history/[id]/+page.svelte:93-96, :150-156
- **Resolution:** Built as written, on tenant kit 1.7.0.
- **Screens:** [Settings, Save while the API is unreachable](screens/settings-err-submit/README.md), [A ride: Rename while the API is unreachable](screens/ride-detail-rename-err-submit/README.md), [A ride: Delete while the API is unreachable](screens/ride-detail-delete-err-submit/README.md)

### TS-13

**When the viewer loses the connection, the shared page says that the rider is silent** · state · this repository · **fixed**

- **Seen:** With the viewer’s own connection off, the page reads "No signal from the rider since 10:18" after half a minute. It is word for word what it says when the rider has no signal. The refresh that fails is not told apart.
- **Why it matters:** People open this page to know that somebody is all right. It tells them that the rider went quiet when their own phone did.
- **Fix:** Count failed refreshes apart from old figures. The browser is offline: "You are offline. These figures are from 10:18." The viewer is online and the server does not answer: "These figures are from 10:18. The page could not be refreshed and tries again." Keep "No signal from the rider" for an answer whose figures are old.
- **Code:** ui/src/routes/share/+page.svelte:92-96 (silent is computed from the age of the snapshot alone)
- **Resolution:** Built. The sentence for a server that cannot be reached comes after two failed refreshes in a row; a phone without a connection is told at once.
- **Screens:** [A shared ride, the viewer’s own connection drops](screens/share-err-viewer-offline/README.md)

### TS-14

**On a wide screen the ride pages stretch and the titles stand away from their content** · layout · this repository · **fixed**

- **Seen:** At 1920 px Pause and Finish are about 820 px wide each and Share this ride 1,660 px. On this phone is one column of cards across the whole window. Settings and History centre their content, so their titles stand 50 to 600 px to the left of it. Moving between entries, the content starts at three different places.
- **Why it matters:** DESIGN 2.1 fixes a centred block of 920 px from 1280 px up. Buttons of that width have no shape, and a title far from its content reads as another column.
- **Fix:** The kit’s Page (KIT-06): one centred block of 920 px, from 1280 px up two columns of 448 px. Ride: figures and controls left, sharing, cues and sensors right. On this phone: waiting left, recent right. Settings: the ride settings left, cues and sharing right. The dashboard takes its columns from its own width and not from `landscape:`: two up to 599 px, four from 600 px, because four in 448 px would be tiles of 106 px. The code cites § 8 of the design for "4 sideways". Owner question: may the dashboard show two columns on a wide window?
- **Code:** ui/src/routes/(offline)/ride/+page.svelte:170 and rides/+page.svelte:183 (no width); ui/src/routes/(app)/settings/+page.svelte:42; history/+page.svelte:22-28 (PageHeader outside the block); ui/src/lib/ride/dashboard/Dashboard.svelte:38
- **Same cause as:** KIT-06
- **Resolution:** Built for a phone. On a wide window the dashboard keeps four columns: the owner decided against two (2026-12-24).
- **Screens:** [Ride, before the start](screens/ride-ready/README.md) (desktop-1280-dark, desktop-1280-light, desktop-1920-light), [Ride, recording on a trainer: first screen](screens/ride-static/README.md) (desktop-1280-dark, desktop-1280-light, desktop-1920-light), [Ride, recording on a trainer: scrolled to the end](screens/ride-static-end/README.md) (desktop-1280-dark, desktop-1280-light, desktop-1920-light), [Ride, recording a route: page 1](screens/ride-route/README.md) (desktop-1280-dark, desktop-1280-light, desktop-1920-light), [Ride, recording a route: page 2, the track](screens/ride-route-track/README.md) (desktop-1280-dark, desktop-1280-light, desktop-1920-light), [Ride, paused](screens/ride-paused/README.md) (desktop-1280-dark, desktop-1280-light, desktop-1920-light), [Ride, recording a route with no sensor and location refused](screens/ride-missing/README.md) (desktop-1280-dark, desktop-1280-light, desktop-1920-light), [Ride, sharing: what the link shows](screens/ride-share/README.md) (desktop-1280-dark, desktop-1280-light, desktop-1920-light), [Ride, sharing: a live link](screens/ride-share-live/README.md) (desktop-1280-dark, desktop-1280-light, desktop-1920-light), [Ride, one left unfinished](screens/ride-recovered/README.md) (desktop-1280-dark, desktop-1280-light, desktop-1920-light), [On this phone](screens/rides/README.md) (desktop-1280-dark, desktop-1280-light, desktop-1920-light), [On this phone, a ride the server refused](screens/rides-refused/README.md) (desktop-1280-dark, desktop-1280-light, desktop-1920-light), [History](screens/history/README.md) (desktop-1280-dark, desktop-1280-light, desktop-1920-light), [A ride: route, map and charts](screens/ride-detail/README.md) (desktop-1280-dark, desktop-1280-light, desktop-1920-light), [Settings](screens/settings/README.md) (desktop-1280-dark, desktop-1280-light, desktop-1920-light), [Edit dashboard, static rides](screens/dashboard-edit/README.md) (desktop-1280-dark, desktop-1280-light, desktop-1920-light)

### TS-20

**Delete from this phone does not fit its button** · layout · this repository · **fixed**

- **Seen:** At 390 px the label touches both edges of a button half the width of the card. At 360 px the two buttons stack and it fits.
- **Why it matters:** It is the button that deletes a ride for good, and it looks broken: the kit rates the same fault as major (KIT-07).
- **Fix:** The kit’s FormActions row (KIT-07), which wraps by the width of the labels, in place of the copied grid class.
- **Code:** ui/src/routes/(offline)/rides/+page.svelte:213
- **Same cause as:** KIT-07
- **Resolution:** Built as written, on tenant kit 1.7.0.
- **Screens:** [On this phone, a ride the server refused](screens/rides-refused/README.md) (phone-390-dark, phone-390-light), [On this phone, a ride the server keeps failing on](screens/rides-err-stuck/README.md) (phone-390-dark, phone-390-light)

### TS-38

**The app’s own navigation entries have no icon** · visual · this repository · **fixed**

- **Seen:** Ride, History, On this phone and Settings stand beside an empty space where Change theme and Sign out have their icon.
- **Why it matters:** The two least used entries are the ones the eye finds. An icon is also needed before an entry can be a tab (TS-07). The kit rates the same hole as major (KIT-05).
- **Fix:** The kit exports icons for its own entries only, so @lucide/svelte goes into ui/package.json at the kit’s version. nav.ts is typed NavEntry[] and gets a bicycle, a clock, a phone and a gear. Account, Users and Roles get theirs from the kit.
- **Code:** ui/src/lib/nav.ts:2-7; ui/package.json
- **Same cause as:** KIT-05
- **Resolution:** Built as written, on tenant kit 1.7.0.
- **Screens:** [More sheet](screens/more-sheet/README.md), [More sheet, administrator](screens/more-sheet-admin/README.md), [Home](screens/home/README.md) (desktop-1280-dark, desktop-1280-light, desktop-1920-light, tablet-768-light), [Ride, before the start](screens/ride-ready/README.md) (desktop-1280-dark, desktop-1280-light, desktop-1920-light, landscape-844-light, tablet-768-light), [History](screens/history/README.md) (desktop-1280-dark, desktop-1280-light, desktop-1920-light, tablet-768-light), [On this phone](screens/rides/README.md) (desktop-1280-dark, desktop-1280-light, desktop-1920-light, landscape-844-light, tablet-768-light), [Settings](screens/settings/README.md) (desktop-1280-dark, desktop-1280-light, desktop-1920-light, landscape-844-light, tablet-768-light)

### TS-46

**Missing, refused and unreachable pages are bare text without a way back** · state · kit · **fixed**

- **Seen:** An unknown address, a ride that does not exist and a page without permission are two lines of unstyled text in the top left corner, without a document title. When the API cannot be reached, the page is the framework’s own. None has a link or Try again.
- **Why it matters:** DESIGN 8.3 asks every page for a not-found and a cannot-reach state. Here a mistyped or old link ends the visit.
- **Fix:** Two pages, because two things fail. (1) One generated +error.svelte at the root, drawing a new ErrorScreen (one centred card outside the shell, as DESIGN 3.4 asks: h1, one sentence, one action). 404 and 403: "Page not found", "It may have moved, or you may not have access to it.", "Go to the home page". 503: "Can't reach the server", "You are still signed in. Try again in a moment.", "Try again". Any other status: "Something went wrong", the kit's message for it, "Try again". Without a connection (navigator.onLine is false, also when SvelteKit reports a status of its own): "No connection", "Try again when you're back online.", "Try again", which loads the data again and not the page. A tenant with offline screens lists them there, as KIT-56 does. (2) With the API down the session check fails before any route is chosen, and it must keep failing there (letting the request through would serve pages without a check). SvelteKit answers that with the static error.html, so the kit generates one: the same card and words that hold for every status it can carry ("This page can't be shown", the message, "Try again"), in the device's own system colours, because the app's stylesheet and theme do not reach that file. Both files are the tenant's own, written once like app.html: an upgrade refuses to write a kit file where a tenant has its own, and one tenant has both already. A tenant with its own pages keeps them; the others get these. ErrorScreen stays in the package. In trackstand: TS-71 says what this app’s copy of the file adds during a ride.
- **Code:** go/scaffold/templates/ui/tenant/ui/src/routes (no +error.svelte), go/scaffold/templates/ui/tenant/ui/src (no error.html), go/scaffold/repo.go (tenantFilesSince)
- **Same cause as:** KIT-03
- **Resolution:** Came with tenant kit 1.7.0, whose own tests for it run in this app.
- **Screens:** [Unknown page, signed in](screens/not-found/README.md), [History, administrator (may not read rides)](screens/forbidden/README.md), [A ride that does not exist](screens/ride-detail-missing/README.md), [History while the API is unreachable](screens/history-err-unreachable/README.md), [Settings, Save while the API is unreachable](screens/settings-err-submit/README.md), [A ride: Rename while the API is unreachable](screens/ride-detail-rename-err-submit/README.md), [A ride: Delete while the API is unreachable](screens/ride-detail-delete-err-submit/README.md), [A ride: Delete tapped twice while the answer is held back](screens/ride-detail-err-delete-twice/README.md)

### TS-47

**When storage fails, two alerts give two different causes** · state · kit · **fixed**

- **Seen:** With writes refused, as on a full phone, one alert says "This app was updated in another tab. Reload to keep saving on this device." and the next "Couldn’t save. This device’s storage is not available to this app." After a real update in another tab the same pair appears, and then the second one is wrong.
- **Why it matters:** A rider with a full phone reloads in vain. The two boxes and the Reload button take the first 230 px of a phone.
- **Fix:** OfflineError gets an optional `reason`, and lostBy takes it. "updated": the store was closed by a versionchange with a new version; "signed_out": by one without, which is a deleted database; "full": QuotaExceededError; "blocked": the rest, also a connection that the browser dropped. Sentences of the shell: updated as today; "You signed out in another tab. Reload to sign in."; "This phone has no room left for this app. Free some space, then reload."; "This device's storage is not available to this app." Each has Reload. The page always says the outcome beside its form, "Couldn't save.", at every try, because the shell's alert can be off the screen; it no longer says a cause. The sample page and the add-offline-screen skill show this, and that an entry which is too large gets its own sentence, because the shell does not speak for that one; a tenant's own pages keep their sentence until the tenant changes it. PATTERNS P15 gets these among the offline shell notices; the table of DESIGN 8.2 for (offline), an owner decision, is not touched. In trackstand: ride/+page.svelte and dashboard/edit/+page.svelte keep the outcome ("Couldn’t save.") and drop the cause, which the kit’s alert then gives.
- **Code:** ui/packages/tenant-kit-ui/src/lib/offline/errors.ts, store.ts:117,260; go/scaffold/templates/ui-offline/kit/ui/src/lib/offline/client.ts.tmpl, storage-lost.ts.tmpl; ui-offline/kit/ui/e2e/offline-unit.spec.ts.tmpl:83; ui-offline/tenant items/new/+page.svelte.tmpl:90; add-offline-screen/SKILL.md.tmpl:213; ui/design-system/PATTERNS.md P15
- **Same cause as:** KIT-52
- **Resolution:** Came with tenant kit 1.7.0, with the app’s own part built.
- **Screens:** [Ride, Start while the phone’s storage refuses writes](screens/ride-err-start/README.md), [Ride, the phone’s storage fails during a recording](screens/ride-err-store-lost/README.md), [Ride, the app was updated in another tab](screens/ride-err-updated/README.md), [Edit dashboard, Save refused by the phone’s storage: what the person sees](screens/dashboard-edit-err-storage/README.md)

### TS-48

**The current page is not marked in the light side navigation** · usability · kit · **fixed**

- **Seen:** On Ride, History and Settings all entries look the same in light. In dark the current one is a darker box.
- **Why it matters:** Somebody who comes back to the tab cannot see where they are in nine entries.
- **Fix:** Use the selected look the kit already has for a radio row and a pressed chip: --accent fill and a 1 px --primary border, in the side navigation and in More. The border, not the fill, carries it (--accent on --card is 1.09:1); hover stays the fill alone. Changes COMPONENTS 10.
- **Code:** ui/packages/tenant-kit-ui/src/lib/components/app-shell/app-shell.svelte:101
- **Same cause as:** KIT-04
- **Resolution:** Came with tenant kit 1.7.0, whose own tests for it run in this app.
- **Screens:** [Ride, before the start](screens/ride-ready/README.md) (desktop-1280-light, desktop-1920-light, landscape-844-light, tablet-768-light), [Ride, recording on a trainer: first screen](screens/ride-static/README.md) (desktop-1280-light, desktop-1920-light, landscape-844-light, tablet-768-light), [History](screens/history/README.md) (desktop-1280-light, desktop-1920-light, tablet-768-light), [On this phone](screens/rides/README.md) (desktop-1280-light, desktop-1920-light, landscape-844-light, tablet-768-light), [Settings](screens/settings/README.md) (desktop-1280-light, desktop-1920-light, landscape-844-light, tablet-768-light), [Account](screens/account/README.md) (desktop-1280-light, desktop-1920-light, tablet-768-light), [Users](screens/admin-users/README.md) (desktop-1280-light, desktop-1920-light, tablet-768-light), [Roles](screens/admin-roles/README.md) (desktop-1280-light, desktop-1920-light, tablet-768-light)

### TS-49

**Account and the administration pages do not use the page widths of the design** · layout · kit · **fixed**

- **Seen:** At 1280 px Account is one 448 px column at the left edge with the rest of the window empty. Users and Roles run across the whole window, 1,660 px at 1920, with a row’s name far from its actions.
- **Why it matters:** DESIGN 2.1 asks for a centred 920 px block of two columns.
- **Fix:** A Page component with the block built in: one column to 1279 px (720, or 448 for a form), then 448 + 24 + 448 centred, with Page.Main and Page.Aside; the title row spans both, and so does any other child of Page: controls, an alert, a table. FormFrame keeps its 920 px block and offers the same two columns: a form without optional fields uses the left one only, one with its own grid keeps it. Column map: Users, Roles and Access tokens left, their note right; Account: roles and password left, single sign-on and the tenant's sections right; Add user: username and passwords left, Roles right, buttons last on the left. A right column with little in it is accepted by 2.1. A tenant's section may name its column (`column: 'main'` in account-sections; right without it), because an approved design can have it on the left.
- **Code:** ui/packages/tenant-kit-ui/src/lib/components/app-shell/app-shell.svelte:153; ui/packages/tenant-kit-ui/src/lib/patterns/FormFrame.svelte
- **Same cause as:** KIT-06
- **Resolution:** Came with tenant kit 1.7.0, whose own tests for it run in this app.
- **Screens:** [Account](screens/account/README.md) (desktop-1280-dark, desktop-1280-light, desktop-1920-light), [Users](screens/admin-users/README.md) (desktop-1280-dark, desktop-1280-light, desktop-1920-light), [Roles](screens/admin-roles/README.md) (desktop-1280-dark, desktop-1280-light, desktop-1920-light), [Add user, as a page (no-JS route)](screens/admin-users-add-page/README.md) (desktop-1280-dark, desktop-1280-light, desktop-1920-light)

### TS-50

**The links in the error summary are 18 px high** · accessibility · kit · **fixed**

- **Seen:** Each refused field is a link of 18 px in the box above the form, one under the other.
- **Why it matters:** DESIGN 5: 44 px for everything that can be tapped. Two sentences for two fields are easy to confuse with a thumb.
- **Fix:** Each error is a block link of at least 44 px.
- **Code:** ui/packages/tenant-kit-ui/src/lib/components/form-error-summary/form-error-summary.svelte
- **Same cause as:** KIT-09
- **Resolution:** Came with tenant kit 1.7.0, whose own tests for it run in this app.
- **Screens:** [Settings, values refused](screens/settings-refused/README.md), [Settings, wheel size out of range](screens/settings-err-wheel/README.md), [Settings, cues refused](screens/settings-err-cues/README.md), [Account, sharing privacy refused](screens/account-privacy-refused/README.md)

### TS-51

**The button of the sign-out question is wider than its dialog** · layout · kit · **fixed**

- **Seen:** "Sign out and keep 2 changes on this device" is a 344 px button that cannot wrap. In the 384 px dialog on a desktop it ends 52 px outside the box; on a phone it ends 3 px outside, and Stay with it.
- **Why it matters:** The dialog looks broken at the moment it asks for trust.
- **Fix:** One FormActions component for the footer of every form, in place of the copied grid class, and the same row inside AlertDialog.Footer: a wrapping row; each button flex 1 1 9.375rem, min-width fit-content, white-space normal. Tried in Chromium: two short labels stay side by side from 326 px up, a long one puts the buttons on two lines, and at 200 % text a label that is wider than the sheet wraps inside its button. In trackstand: the label stays, since the offline design fixes it as an owner decision; the button wraps.
- **Code:** go/scaffold/templates/ui-sso/kit/ui/src/routes/(app)/admin/users/[id]/relink/+page.svelte.tmpl; ui/packages/tenant-kit-ui/src/lib/components/alert-dialog/alert-dialog-footer.svelte
- **Same cause as:** KIT-07
- **Resolution:** Came with tenant kit 1.7.0, whose own tests for it run in this app.
- **Screens:** [Sign out with unsent changes](screens/sign-out-err-unsent/README.md) (desktop-1280-light, tablet-768-light), [Sign out with unsent changes, once the More sheet is closed](screens/sign-out-err-dialog/README.md)

### TS-63

**Change single sign-on does not fit its button** · layout · kit · **fixed**

- **Seen:** At 390 px the label touches both edges of the button; at 360 px it is cut.
- **Why it matters:** The main action of the sheet looks broken.
- **Fix:** One FormActions component for the footer of every form, in place of the copied grid class, and the same row inside AlertDialog.Footer: a wrapping row; each button flex 1 1 9.375rem, min-width fit-content, white-space normal. Tried in Chromium: two short labels stay side by side from 326 px up, a long one puts the buttons on two lines, and at 200 % text a label that is wider than the sheet wraps inside its button.
- **Code:** go/scaffold/templates/ui-sso/kit/ui/src/routes/(app)/admin/users/[id]/relink/+page.svelte.tmpl; ui/packages/tenant-kit-ui/src/lib/components/alert-dialog/alert-dialog-footer.svelte
- **Same cause as:** KIT-07
- **Resolution:** Came with tenant kit 1.7.0, whose own tests for it run in this app.
- **Screens:** [Change single sign-on sheet](screens/admin-users-relink/README.md) (phone-360-light, phone-390-dark, phone-390-light), [Change single sign-on sheet, refused](screens/admin-users-relink-err/README.md) (phone-390-dark, phone-390-light)

### TS-69

**When the rider stops at a light, followers read "No signal from the rider"** · content · this repository · **fixed**

- **Seen:** Tried against the real server with a ride by GPS. The rider stops, the app pauses by itself after 5 s and sends nothing more. In the picture, 37 s after the last figures, the share page says "No signal from the rider since 11:13", above a card still called Now with 31.0 km/h. Riding on clears it. A pause by hand does the same (read in the code). The words are the same as for a rider who has lost the connection, so the two cannot be told apart.
- **Why it matters:** People open this page to know that somebody is all right. Every long light and every coffee looks like an accident.
- **Fix:** An optional field 11 in Snapshot carries the state, recording or paused. A paused phone goes on sending, without speed, heart rate, cadence and power, so that a share page opened before the change shows no false speed either. shared.ts passes on the state and the time of the last sample (started_at plus t_ms, which stands still in a pause). The page says "Paused since 10:12" and calls the card "Last figures". A locked phone stops sending: once the last state is paused, the page says "Paused since 10:12. Last heard from at 10:20." and never "No signal". That stays for a ride that was recording, and for a phone with an older copy of the app, which sends no state. Owner question: may everybody who has the link learn that the rider stands still? Without an answer this is not built.
- **Code:** proto/trackstand/v1/shares.proto:12-43 (Snapshot); ui/src/lib/ride/session.ts:138-151 (feed); ui/src/lib/ride/live.ts:12-29 (snapshotOf); ui/src/lib/server/shared.ts:36-46; ui/src/routes/share/+page.svelte:18, :64, :92-100
- **Resolution:** Built (owner, 2026-12-24). The page says "Paused since 10:12" and "Last figures", and "Paused since 10:12. Last heard from at 10:20." when the phone falls silent. The hidden start and end stay hidden while the rider stands still. A phone with an older copy of the app sends no state, and its page reads as before.
- **Screens:** [A shared ride whose rider stopped at a light: the app paused by itself](screens/share-err-paused/README.md), [A shared ride, no signal from the rider](screens/share-silent/README.md)

### TS-70

**A paused ride looks like one that is running** · state · this repository · **fixed**

- **Seen:** Paused by hand at 0:10:40, with the sensors still sending. Ten minutes later every tile is the same: 31.1 km/h, 147 bpm, 212 W, 0:10:40. The phone has not kept a single new sample and does not say that the rider is moving. After Resume the ride time jumps to 0:20:46. Only the title and the word Resume differ from a running ride, and in landscape the title is above the screen when the buttons are in view.
- **Why it matters:** A rider who forgets Resume rides on without a recording, and a frozen 31.1 km/h tells them that all is well.
- **Fix:** A band above the tiles says which pause it is; the recorder knows it and has to pass it on. By itself: "Paused. Goes on when you move." By hand: "Paused since 10:42. Nothing is recorded." The tiles go on the muted ground, with a dash for speed, heart rate, cadence and power; ride time counts pauses and goes on, distance and moving time stand still. After a pause by hand the band can turn into "You are moving. Resume?" with Resume, and one spoken cue says it unless cues are muted. That is armed when the bike has stood still (under 1 km/h for 5 s, as the automatic pause counts it) or 60 s after the pause, whichever comes first, so that a roll to a stop does not set it off. It then fires after 5 s at 8 km/h or more, which is faster than anybody walks a bike and slower than most riding. Owner question (1b in the summary): may a paused ride look different? Without an answer this is built.
- **Code:** ui/src/lib/ride/recorder.ts:37-38 (1 km/h, 5 samples), :99 (autoPaused), :174 (figures are set only by record), :218 (a pause by hand ignores movement); ui/src/routes/(offline)/ride/+page.svelte:166, :191-193
- **Resolution:** Built, with the cue spoken once per pause. The band moves the buttons down until the ride screen has its fixed bar (TS-02).
- **Screens:** [Ride, paused](screens/ride-paused/README.md), [Ride, paused by hand, ten minutes later with the sensors still sending](screens/ride-paused-moving/README.md)

### TS-71

**Without a connection, a tap on History during a ride ends on "500 Internal Error"** · state · this repository · **fixed**

- **Seen:** With no connection during a recording, a tap on History, Settings or Account replaces the ride with two lines of unstyled text, "500" and "Internal Error", and no link. The recording goes on unseen: 150 samples, 212 a minute later. The browser’s Back returns to the ride. A reload, the usual answer to such a page, stops the recording and shows "You are offline".
- **Why it matters:** Riding without a signal is what this app is built for. The rider reads that it has failed, and does the one thing that stops the ride.
- **Fix:** The root error page that the kit writes once (KIT-03) belongs to the app. This app’s copy asks $rideActive first. During a ride every status keeps the title that KIT-03 gives it ("No connection" when the browser is offline), then says "Your ride goes on.", and its one action is Back to the ride. It does not depend on the browser being offline: with a dead signal a phone often still reports a connection, and only the request fails. Without a ride it is the kit’s page.
- **Code:** ui/src/routes (no +error.svelte)
- **Same cause as:** KIT-03
- **Resolution:** Built as written, on tenant kit 1.7.0.
- **Screens:** [Ride, History tapped with no connection during a recording](screens/ride-err-offline-nav/README.md)

### TS-75

**Update ready reloads the page in the middle of a ride** · state · kit · **fixed**

- **Seen:** With a newer version waiting, the sync sheet offers Update ready during a recording and says nothing about the ride. Pressed, it loads the page: 151 samples, 153 a minute later. The measurement and what follows from it are in TS-67.
- **Why it matters:** One tap on a helpful button stops the recording, and the time until the rider notices is lost.
- **Fix:** The offline library gets `hold(sentence)`, which returns a release: a screen calls it while something runs that a reload would end. While anything holds, the sheet does not offer the button and says the sentence of that hold, as deferSignIn takes one, because only the app can name what is running; without one it says "An update is ready. You can apply it when you are done here." P15 gets the row. A hold covers its own tab: only the tab that asked reloads. A new build that raises the version of the store still closes the store of the other tabs, which KIT-52 explains with its cause. The Reload of a storage failure stays, since nothing can be saved then. In trackstand: lib/ride/session.ts takes the hold when a ride starts or resumes, with "An update is ready. You can apply it after your ride.", and releases it when the ride is finished or $storageLost is set.
- **Code:** go/scaffold/templates/ui-offline/kit/ui/src/lib/offline/client.ts.tmpl:207, SyncHost.svelte.tmpl, routes/(offline)/offline/sync/+page.svelte.tmpl; ui/packages/tenant-kit-ui/src/lib/patterns/SyncSheet.svelte; ui/design-system/PATTERNS.md P15
- **Same cause as:** KIT-57
- **Resolution:** Came with tenant kit 1.7.0: an update of the app waits while a ride is open, and the app says so.
- **Screens:** [Sync sheet during a ride, an update is ready](screens/sync-update-ready/README.md), [Sync sheet, after Update ready was pressed during a ride: the recording has stopped](screens/sync-err-ride/README.md)

### TS-76

**A second tap on Create user sends the form again** · state · kit · **fixed**

- **Seen:** Tried in this app with the answer held back by 1.5 s: two taps, two requests, and after the first the button is neither disabled nor marked as busy. Reset password and Change single sign-on use the same helper.
- **Why it matters:** On a slow line nothing shows that the tap was taken. A second request for the same person can only be refused, because the name is taken by then.
- **Fix:** savedAs cancels a submit while the same form waits for an answer, and marks the button that sent it with aria-busy and aria-disabled, its label unchanged. aria-disabled and not disabled: Button draws both the same, the guard already stops the second request, and the focus stays where it is. COMPONENTS 1 says: aria-busy, with aria-disabled where the submit is guarded (savedAs, once), otherwise disabled, as the sign-in and the password forms do. The guard ends with the answer, and also when the submit is cancelled or aborted, because SvelteKit does not call back then. It is exported as `once(submit)` for a helper that does not use savedAs. A page with a submit of its own around savedAs (New access token, Add user) wraps that submit in `once`, because savedAs sees an answer only if the page passes it on; the inner guard recognises the same submission by its controller and does not stop it. The add-screen skill gives out a savedInSheet without a guard, which glpbuddy copied: it uses `once`. A double tap without JavaScript, a reload that posts again and an answer that never arrives are not solved by it: there the API must know a repeated request. No request message changes for that; the kit has two ways. `replay` with rpc.ReplayTx (v1.5.0) does all of it, and keeps every answer for 90 days. `own_idempotency_key` (v1.5.1) only passes the Idempotency-Key header on to the method: the tenant stores the key and a hash of what was sent with the entry, under a unique index per person, and looks it up (commsgun has this, per app); no second copy of the entry exists. In both ways a repeat with the same content gets the stored entry, and the same key with other content is refused with "This was already saved, with the values from before your change. You can change it in the list.", a new row of DESIGN 8.2; answered with the old entry, a correction would be lost under "Saved". The add-screen skill says so, and how a form carries the key: a hidden field made with the page. A form with typed values keeps its key until its save is stored, also when the data of the page loads again; a button that adds something at once keeps it only until the page has loaded again and shows what is stored, or a second press that is meant would be dropped. After a stored save there is a new key at once. The key is checked against a pattern and a length, because the kit passes it on unread. One more try with the same key when the API answers Aborted (two presses at the same moment on Postgres). What the person is told when no answer arrives is KIT-67. errors.ts gives idempotency_key_reused the sentence of DESIGN 8.2 (today "That is not possible for this account") and tells Aborted apart; the action tries once more.
- **Code:** ui/packages/tenant-kit-ui/src/lib/patterns/drawer.ts:245 (savedAs); go/scaffold/templates/ui*/kit/ui/src/routes/(app)/account/tokens/new, admin/users/new; go/scaffold/templates/base/kit/.agents/skills/add-screen/SKILL.md.tmpl:221; ui/design-system/COMPONENTS.md 1; ui/packages/tenant-kit-server/src/errors.ts
- **Same cause as:** KIT-61
- **Resolution:** Came with tenant kit 1.7.0, whose own tests for it run in this app.
- **Screens:** [Add user sheet](screens/admin-users-add/README.md), [Reset password sheet](screens/admin-users-password/README.md), [Change single sign-on sheet](screens/admin-users-relink/README.md)

### TS-77

**On a phone in landscape a failed Add user is told out of sight** · state · kit · **fixed**

- **Seen:** Tried with a failing server, from the Create user button: at 844 by 390 the message "Couldn’t save." ends 105 px above the screen. At 390 by 844 and at 320 by 640 it is in view.
- **Why it matters:** The person sees a button that does nothing and presses it again, or leaves believing that it was saved.
- **Fix:** The alert sticks to the top of what scrolls: in the sheet at a negative `top` as large as the sheet's own padding, or the form shows in a gap of 10 px above it; in FormFrame as a page (KIT-38) at 0. Its background is opaque. Save stays under the finger as the retry: FormSheet and FormFrame measure the pressed button before and after the alert appears and scroll by the difference, with the browser's own scroll anchoring off for that moment (Safari has none, Chrome would correct twice). Focus does not move. While the alert stands, the scroller gets a scroll-padding of its height, so that a focused field is never under it. It goes at the next `submit` event of the form, which FormSheet listens to itself. PATTERNS P1 says so. A refusal is not touched: there the focus goes to the first refused field, or to the summary when no field was refused (KIT-50).
- **Code:** ui/packages/tenant-kit-ui/src/lib/patterns/FormSheet.svelte, FormFrame.svelte; ui/design-system/PATTERNS.md P1
- **Same cause as:** KIT-64
- **Resolution:** Came with tenant kit 1.7.0, whose own tests for it run in this app.
- **Screens:** [Add user sheet, the server fails (simulated)](screens/admin-users-add-err-failed/README.md) (landscape-844-light)

### TS-78

**At 200 % text a long name pushes a dialog out of its own box** · accessibility · kit · **fixed**

- **Seen:** At 390 px and 200 % text the title, the sentence and both buttons of the Unlink dialog run past its edge and past the screen. In Change single sign-on the title starts level with the drag handle, the name runs out of the panel, and its last line lies on the text below.
- **Why it matters:** DESIGN 2: the layout MUST survive 200 % text. The person who needs large text cannot read what they are about to confirm.
- **Fix:** Titles and descriptions of Dialog, AlertDialog and Sheet wrap anywhere, the content grid has a zero minimum width, and the sheet header does not shrink (the panel squeezes it below its own content today).
- **Code:** ui/packages/tenant-kit-ui/src/lib/components/alert-dialog/alert-dialog-content.svelte; ui/packages/tenant-kit-ui/src/lib/components/sheet/sheet-title.svelte; ui/packages/tenant-kit-ui/src/lib/components/sheet/sheet-header.svelte
- **Same cause as:** KIT-42
- **Resolution:** Came with tenant kit 1.7.0, whose own tests for it run in this app.
- **Screens:** [Unlink single sign-on dialog](screens/admin-users-unlink/README.md) (phone-390-text200), [Change single sign-on sheet](screens/admin-users-relink/README.md) (phone-390-text200)

### TS-103

**A save whose answer was lost is told as not saved** · state · kit · **fixed**

- **Seen:** Add user uses the kit's savedAs (read in the code). Tried on the kit's own app: the change was stored, the answer was dropped, and the sheet said "Couldn't save. Something went wrong on our side and this wasn't saved." Share this ride was tried against the real server: the link was made and its answer dropped. The page says "Couldn’t make a link. Try again." and lists nothing. After four more links the server refuses the next one, "it has 5 live links", over a list of four.
- **Why it matters:** The person saves again. For a new user the second try is then refused as a name that is taken, and nothing says why.
- **Fix:** One more outcome, in the words "No answer. We can't tell whether it worked. Check before you try again.", for a save and for Disable or Revoke alike. saveFailure also returns which outcome it is, so that a form whose second try does no harm (a setting, a delete) can say so instead: there is nothing to check. saveFailure (KIT-66) uses it only where it is true. It reads `result.status`, or else the status that the error carries: a request of the browser that failed (500 without a status of its own) is "no answer", or "no connection" when the device was offline as the button was pressed, a value that every caller reads at that moment; 502 and 504 are "no answer"; 503 keeps "this wasn't saved". On the server only DeadlineExceeded changes: errors.ts answers 504 with this sentence, which a form that returns fail(status, message) then shows by itself, with or without JavaScript. The session check keeps 503 for its own time limit, because the action has not run. The error page and the add-screen skill treat 504 like 503, and Sign in says for both what KIT-11 has where nothing was being saved. Accepted: a call that breaks because the API was stopped keeps 503, although it may have been stored in the milliseconds between the commit and the answer. After every "No answer", a refusal with status 504 included, the list must show what is stored. One principle: a lost answer loads what a stored one would have loaded, and never replaces a typed value. The caller decides whether to load, and the package has one function for it, loadAgain(). That one knows two things by itself, both by registration: it waits for an open FormSheet, and does nothing on a page in FormFrame. It is called for the page under a FormSheet when that sheet closes and a save in it got no answer, whatever its alert says by then; and by an action whose success refreshes the page it stands on (Disable, Enable, roles, Revoke, Sign out of a device). It is not called by a form that is open as a page, because its success would have left the page; nor by a form whose fields are drawn from the page's data, because a second Save sets the same values, unless that Save would be refused without the load, as with a version (trackstand TS-12). loadAgain calls refreshAll (invalidateAll, which the generated pages and the skill use today, resets page.state and so closes an open sheet), waits while a FormSheet is open, as registerSheet knows it (Roles, More and dialogs do not count), and is dropped when the person goes to another page. It does nothing on a page in FormFrame, which registers itself (KIT-38), so that an Undo tapped there does not replace what is typed. A sheet or a form page that holds a list of its own gives its own load, loadAgain(load): that one neither waits for the sheet nor is skipped, keeps what is typed itself, and still starts only after the question below. A load of a sheet's own is dropped when that sheet closes, or it would open the sheet again over the next one; the page under it loads then, as after any save without an answer. The caller does not await it: busy ends with the answer. Undo and savedAs with after: "stay" load through it too, also after an answer: today they load at once, and what was typed in an open sheet can be lost (happybabytracker HB-86). An action that loads shows its "no answer" itself, a refusal with status 504 included, and does not put it into page.form, because the load clears that. (A page's form prop stays.) A toast never waits for a load: UsersScreen takes the outcome from its callbacks (onDisable and onEnable may return a promise of it) and not from the changed list. An Undo without an answer offers no "Try again" (KIT-38): the Undo of a delete adds the entry anew, and a second one would add it twice. Any of these loads starts only when GET /api/session (KIT-66) has answered 200, because a load without a connection would put an error page in its place; without that the question is asked again after 5 s, at the `online` event and when the page becomes visible. A 401 ends the asking. A failure with status 500 or more is drawn without the summary's title "Check the fields with a message." (KIT-50). New access token adds: "If the token is in the list, revoke it and create another.", since its text was in the lost answer. Change password has nothing to check, so it adds: "If your current password is refused next time, the new one is already set." DESIGN 8.2 gets the row. A second Save that stores twice is KIT-61. Tests: drop the answer after the server stored it; refuse the connection; hold the API past its limit. UsersScreen's part is in ui/packages/tenant-kit-ui/src/lib/screens/UsersScreen.svelte:204. In trackstand: Settings, Sharing privacy and Delete have their own words for it (TS-12). Share this ride keeps "Couldn’t make a link. Try again.", which is true for the rider: the link was only in the lost answer, and the server keeps no more than its hash, so nobody can open it. What is left is that it counts towards the five and cannot be revoked on the phone; TS-35 gives the refusal a sentence that says so. The contract has no call that lists the links of a ride, and a second try cannot name the first one, so clearing it is left to a later change: an optional share_id in MintShareRequest, chosen by the phone, with which a second try renews the same link and Revoke finds it.
- **Code:** ui/packages/tenant-kit-ui/src/lib/patterns/drawer.ts:259 to 262; ui/packages/tenant-kit-server/src/errors.ts:15, README.md:57, tests/errors.test.ts:13, auth.ts (currentUser); go/scaffold/templates/ui/kit/ui/src/routes/login/+page.server.ts.tmpl:47, :75; go/scaffold/templates/base/kit/.agents/skills/add-screen/SKILL.md.tmpl:101; ui/design-system/DESIGN.md 8.2, 8.3; PATTERNS P6; the reload: go/scaffold/templates/ui/kit/ui/src/routes/(app)/admin/users/+page.svelte.tmpl (send), account/tokens/+page.svelte.tmpl, account/tokens/new/+page.svelte.tmpl
- **Same cause as:** KIT-67
- **Resolution:** Came with tenant kit 1.7.0, whose own tests for it run in this app.
- **Screens:** [Add user sheet, the username is taken](screens/admin-users-add-err-taken/README.md), [Ride, a share link that got no answer](screens/ride-share-err-failed/README.md)

### TS-105

**Enter in a heart-rate field overwrites the zones that were typed** · usability · this repository · **fixed**

- **Seen:** Found in the review of the first fixes, not in a picture. "Set from maximum heart rate" is the first submit button of its form, so Enter in any field presses it. With 141 typed for zone 3, Enter put 133 back, and nothing was saved.
- **Why it matters:** Enter is how a keyboard and many phone keyboards send a form. Here it throws the typing away.
- **Fix:** Enter saves the card, with and without JavaScript.
- **Code:** ui/src/routes/(app)/settings/+page.svelte
- **Resolution:** Built as written.
- **Screens:** [Settings](screens/settings/README.md)

### TS-106

**A finished ride can stay on the phone with no way to send or delete it** · state · this repository · **fixed**

- **Seen:** Found in the review of the first fixes; the state was made by hand. Send again discards the waiting parts and queues them again in two writes. A tab that closes in between leaves "On this phone only · Finished" with no button, the header says "Synced", and Sign out deletes the ride without a question.
- **Why it matters:** The ride is lost although the phone still has it.
- **Fix:** Send again queues first and discards after. A finished ride that nothing would send gets Send again and Delete from this phone, and Sign out asks about it.
- **Code:** ui/src/lib/ride/chunks.ts (resend, isStranded); ui/src/lib/ride/sign-out.ts
- **Resolution:** Built as written. Since tenant kit 1.9.0 the sync status counts such a ride too ("1 not sent" in place of "Synced"), and its sheet leads to it.
- **Screens:** [On this phone](screens/rides/README.md)

### TS-110

**A share link whose answer was lost is live, and the app does not show it** · state · this repository · **fixed**

- **Seen:** Missed by the audit and found by the review of the second round. When the answer to Create link is lost, the sheet says "Couldn’t make a link. Try again.", but the server has made it. Five lost answers make five live links that the phone does not list.
- **Why it matters:** A link that shows where the rider is cannot be revoked until the ride has ended.
- **Fix:** Say that a link may have been made, and ask the server which links the ride has.
- **Code:** ui/src/lib/ride/shares.ts; proto/trackstand/v1/shares.proto
- **Resolution:** Built with a new method, ListShares, which gives a rider the live links of the own ride and never their secret part. A lost link is on the list and can be revoked while the ride is open. After Finish it ends by itself 15 minutes after the server learns of it.
- **Screens:** [Ride, a share link that got no answer](screens/ride-share-err-failed/README.md), [Ride, five live links](screens/ride-share-err-limit/README.md)

### TS-116

**A tab that was open undoes a tightened Sharing privacy** · state · this repository · **fixed**

- **Seen:** Missed by the audit, found in a review. One tab shows the wheel question. In another the rider hides 2000 and 3000 m. "Use this" in the first tab sets both back to 500 m, and nobody is told. "Edit dashboard" does the same.
- **Why it matters:** A link that is already out shows the way home again, which the rider had just hidden.
- **Fix:** A screen changes only its own fields, on the profile as it is kept when it saves. If those fields were changed since the screen read them, the save is refused and says so.
- **Code:** ui/src/lib/ride/profile-sync.ts
- **Resolution:** Built as written. The dashboards of the two kinds of ride are fields of their own. The sentence is the one that a change on another phone has.
- **Screens:** [Ride: the wheel size, asked for once](screens/ride-wheel/README.md), [Edit dashboard, static rides](screens/dashboard-edit/README.md), [Edit dashboard, settings changed on another device](screens/dashboard-edit-err-replaced/README.md)

### TS-117

**A shared ride shows where a rider paused who had no fix in the last second** · state · this repository · **fixed**

- **Seen:** Missed by the audit, found in a review. The phone sends no position with a pause whose last second had no fix, and the server forgets the one that it knew. Until the last minute is uploaded the end is hidden around an older place: with 30 seconds missing the line came within 222 m of a rider who hides 500 m, with 54 seconds up to the door.
- **Why it matters:** The hidden end is what a rider relies on when stopping at home.
- **Fix:** The phone sends the newest position that the ride has. The server keeps the newest one that it knows when a message brings none.
- **Code:** ui/src/lib/ride/live.ts; api/internal/store/shares.go
- **Resolution:** Built as written, for a pause and for a second without a fix while recording. The server covers phones that still run the page of the version before.
- **Screens:** [A shared ride, live with the map](screens/share/README.md), [A shared ride: paused, and then nothing more from the phone](screens/share-paused-silent/README.md)

### TS-118

**A page that was open during an update cannot open Account** · state · this repository · **fixed**

- **Seen:** Missed by the audit, found in a review. The card of the version before asks the new server for the two distances, which it no longer sends. On a ride the whole page becomes "Something went wrong".
- **Why it matters:** The rider meets it in the first hours after an update, perhaps in the middle of a ride.
- **Fix:** The server goes on sending the four values for one version.
- **Code:** ui/src/lib/slots/account.ts
- **Resolution:** Built as written. On such a page Account opens and shows the old card. Saving there is refused and changes nothing, until the page is loaded again.
- **Screens:** [Account](screens/account/README.md)

### TS-119

**The gap in a shared line points to the place that it hides** · state · this repository · **fixed**

- **Seen:** Missed by the audit, found in a review. A ride that passes its start or its end twice has a gap in its line. The gap was a circle with the hidden place exactly in its middle.
- **Why it matters:** Anybody with the link finds the front door in the middle of the gap, whatever distance the rider chose.
- **Fix:** The world is divided into fixed squares. The circle is half as large again, and its middle is the middle of the square that the place lies in.
- **Code:** api/internal/track/track.go
- **Resolution:** Built as written (owner, 2026-12-25). The gap tells the square, 300 m wide at 500 m, not the place in it, and it is nearly always the same; a place near the line between two squares can show both. Everything within the distance stays hidden. The page of a live ride still tells much more to somebody who records it all through the ride with a program and has a road map: at 500 m the start and the end to between 10 and 20 m after one ride, and to under 10 m after three. Decided (owner, 2026-12-25): such a link keeps its current figures, because leaving out the speed changes nothing, and the sheet that makes it says it instead, with the way out: "Someone who records this page during the whole ride can work out where you start and end. For a ride from or to home, choose Figures only." Measured in a review (medians): as built 13, 7 and 4 m after 1, 3 and 10 rides; without the speed the same; without any live figure and drawn anew by the minute 88, 41 and 20 m. A link with the figures only has no position in it. Details are in docs/design.md, section 9.
- **Screens:** [A shared ride, live with the map](screens/share/README.md), [A shared ride, finished](screens/share-finished/README.md)

### TS-121

**The distance on a shared page tells how long the hidden road is** · state · this repository · **fixed**

- **Seen:** Missed by the audit, found in a review. A page with the track shows the distance of the whole ride beside the line. The difference between the two is the length of the hidden road.
- **Why it matters:** With a map and three finished rides a simulation finds the front door to a few metres, whatever circle hides it.
- **Fix:** A page with the track shows the distance of the line that it draws and says so. The whole distance does not leave the server for such a link.
- **Code:** api/internal/service/shares.go; ui/src/routes/share/+page.svelte
- **Resolution:** Built as written (owner, 2026-12-25), live, paused and finished. Without a line there is no distance. A link with the figures only still has the whole distance.
- **Screens:** [A shared ride, live with the map](screens/share/README.md), [A shared ride, finished](screens/share-finished/README.md)

### TS-124

**“Delete from this phone” can delete the ride that is being recorded** · state · this repository · **fixed**

- **Seen:** Missed by the audit, found in a review. On this phone draws its buttons before the page has gone on with a ride by itself. A tap in between deleted that ride.
- **Why it matters:** The ride is lost for good.
- **Fix:** The page looks again when the button is confirmed, and draws the list anew.
- **Code:** ui/src/routes/(offline)/rides/+page.svelte
- **Resolution:** Built as written.
- **Screens:** [On this phone](screens/rides/README.md), [On this phone, delete dialog](screens/rides-delete/README.md)

### TS-127

**Finish uncovers the hidden end until the last minute is uploaded** · state · this repository · **fixed**

- **Seen:** Missed by the audit, found in a review. When the rider tapped Finish, the server forgot the position at once. The last chunk was still on the phone, so the end was hidden round an older place. A ride that passed its end on the way out was drawn right up to it.
- **Why it matters:** Whoever looks at the link in those seconds, or for as long as the phone has no connection afterwards, sees where the rider lives.
- **Fix:** The server keeps the position until every chunk is there, and hides the end round it.
- **Code:** api/internal/store/shares.go; api/internal/service/shares.go
- **Resolution:** Built as written. The position still stands in no answer, and FinishRide forgets it.
- **Screens:** [A shared ride, live with the map](screens/share/README.md), [A shared ride, finished](screens/share-finished/README.md)

### TS-128

**A new link shows where the rider is until the phone sends an accurate position** · state · this repository · **fixed**

- **Seen:** Missed by the audit, found in a review. With no snapshot yet, or with rough fixes only, the end was hidden round the last chunk uploaded. A rider who had come back to a place passed before was drawn right up to it.
- **Why it matters:** A link made at home shows the home for the first seconds, and indoors for as long as the fixes are rough.
- **Fix:** Until the server knows an accurate position or has every chunk, a link with location draws nothing.
- **Code:** api/internal/service/shares.go
- **Resolution:** Built as written. The page then has its sentence for a ride without a track, and no distance.
- **Screens:** [A shared ride, live with the map](screens/share/README.md), [A shared ride, before its first figures](screens/share-waiting/README.md)

### TS-129

**After the clock was set back a shared page can show where the rider is** · state · this repository · **fixed**

- **Seen:** Missed by the audit, found in a review. When the phone’s clock was set back and the page loaded again, the time of the ride stands still until the clock has caught up. The position sent then has the time of the last chunk, and the server ignored it.
- **Why it matters:** With the last chunks still on the phone the line is drawn right up to a rider who is at a place passed before.
- **Fix:** A position with the time of the last chunk counts too. Which of the two is newer nobody can tell, so the end is hidden round both.
- **Code:** api/internal/service/shares.go; api/internal/track/track.go
- **Resolution:** Built as written. A lower time does not occur: the phone never lets the time of a ride fall.
- **Screens:** [A shared ride, live with the map](screens/share/README.md)

## Minor

### TS-15

**Sharing is louder than the ride it belongs to** · hierarchy · this repository · **fixed**

- **Seen:** Under the controls stand the heading Share this ride, up to seven lines about privacy, two choices and a second filled button with the same words as the heading. Mute cues and the sensors, which a rider needs on the way, come after it: 340 px lower on a route.
- **Why it matters:** Two filled buttons compete on a screen read at speed (DESIGN 1.3: one primary action per screen), and the text is read once and scrolled past for the whole ride.
- **Fix:** One outline button "Share this ride" opens a sheet with the choice, the privacy sentence and Create link; on a phone during a ride it is in Menu (TS-02). The page keeps a new link until Done is pressed, so that Escape or a tap beside the sheet does not lose it: it cannot be shown again and counts towards the five. Live links stay on the page as one line with their number. Mute cues moves up beside the controls.
- **Code:** ui/src/lib/ride/ShareSheet.svelte:93-143; ui/src/routes/(offline)/ride/+page.svelte:206, :267-272
- **Resolution:** Built as written, on tenant kit 1.7.0.
- **Screens:** [Ride, recording on a trainer: first screen](screens/ride-static/README.md), [Ride, recording on a trainer: scrolled to the end](screens/ride-static-end/README.md), [Ride, recording on a trainer: whole page](screens/ride-static-full/README.md), [Ride, recording a route: page 1](screens/ride-route/README.md), [Ride, sharing: what the link shows](screens/ride-share/README.md), [Ride, sharing: the link, shown once](screens/ride-share-link/README.md), [Ride, sharing: a live link](screens/ride-share-live/README.md), [Ride, the link just copied](screens/ride-share-copied/README.md)

### TS-16

**The ride disappears from the screen the moment it is finished** · state · this repository · **fixed**

- **Seen:** After Finish the page shows one line ("Saved on this phone. It will be sent when you’re back online.") and the choice for the next ride. Distance, time and speed are gone. The link leads to a list where the ride is a date.
- **Why it matters:** The end of a ride is when a rider wants its figures.
- **Fix:** Show the finished ride as a card with its figures, its sync state and See this ride (its page once sent), and Start a new ride under it.
- **Code:** ui/src/routes/(offline)/ride/+page.svelte:223-230
- **Resolution:** Built as written.
- **Screens:** [Ride, just finished](screens/ride-finished/README.md), [Sync, the session ended with changes waiting](screens/sync-err-sign-in/README.md)

### TS-17

**After "Recording stopped." the only button belongs to another cause** · state · this repository · **fixed**

- **Seen:** When the phone’s storage fails in the middle of a ride, the page says "Recording stopped." and that the data is kept. The figures, Pause and Finish are gone. One button is left, Reload, in the alert at the top, and that alert speaks of an update that did not happen (TS-47). On a full phone a reload leads back to the same failure.
- **Why it matters:** The rider is on the road, reads two reasons, and presses the one button there is in vain.
- **Fix:** The kit corrects the cause (TS-47). Here the ride screen says what follows from it, in one alert: "Recording stopped at 10:42. What was recorded is kept on this phone." For a full phone also "Free some space, then reload to go on with this ride.", with Reload in the same box. After the reload the card for an unfinished ride takes over, as today. This finding is the way on, TS-47 the wrong cause.
- **Code:** ui/src/routes/(offline)/ride/+page.svelte:185-189
- **Resolution:** Built as written.
- **Screens:** [Ride, the phone’s storage fails during a recording](screens/ride-err-store-lost/README.md)

### TS-18

**The same ride has three date formats and two names** · consistency · this repository · **fixed**

- **Seen:** "Route ride, 12/22/2026, 8:08:06 AM" in On this phone is "Casa de Campo and El Pardo, 22 Dec 2026, 07:08 UTC" in History. A share link ends at "09:57". The unfinished ride started at "12/23/2026, 10:00:45 AM". So one ride starts at 8:08 or at 7:08, depending on the page.
- **Why it matters:** The rider was on the bike at 8:08. UTC is right for a server and wrong for a memory. DESIGN 1.5: dates have one definition.
- **Fix:** One function for dates and times, "22 Dec 2026, 08:08", without seconds, used by the ride, phone, history and share pages. The server does not know the time zone, so History draws its dates again in the browser, as the share page does; without JavaScript they stay in UTC and say so. The totals stay in UTC weeks and months, so a ride near midnight can count in the week beside the one its date shows; the table says "Weeks and months in UTC". The name is stored with the ride on the phone and used in the title. Owner question: may History show dates in the rider’s own time zone while its totals stay in UTC?
- **Code:** ui/src/lib/ride/history.ts:1, :10 (whenUtc); ui/src/routes/(offline)/rides/+page.svelte:166, :244; ride/+page.svelte:213
- **Resolution:** Built (owner, 2026-12-24). One function writes every date, shorter the nearer it is: "09:37", "Yesterday 09:37", "22 Dec, 09:37"; of an earlier year "31 Dec 2026, 09:37" at most 30 days back and "22 Nov 2026" beyond (owner, 2026-12-25). History draws a ride’s date again in the browser, in the rider’s own time zone; without JavaScript it stays in UTC, and one line on the page says so. Weeks and months are counted in UTC, and the page says that at the totals.
- **Screens:** [On this phone](screens/rides/README.md), [On this phone, a ride the server refused](screens/rides-refused/README.md), [On this phone, a ride the server keeps failing on](screens/rides-err-stuck/README.md), [On this phone, a refused ride still being recorded](screens/rides-err-open/README.md), [Ride, one left unfinished](screens/ride-recovered/README.md), [History](screens/history/README.md), [History, older rides](screens/history-older/README.md), [A ride: route, map and charts](screens/ride-detail/README.md), [A ride: on a trainer](screens/ride-detail-static/README.md)

### TS-19

**On this phone repeats History, without names and without links** · redundancy · this repository · **fixed**

- **Seen:** Below the rides that wait to be sent stand up to 20 recent rides that are all in History, as cards that lead nowhere. The page has its own entry in the navigation and a button in the header of History that is always there.
- **Why it matters:** Two lists of the same rides, and the one with less in it is a dead end. What the page is for, the unsent rides, is one or two cards at its top.
- **Fix:** Link each recent ride to its page. None leaves the list: the code has it from § 6 of the design document. Without a connection such a link ends on the page of TS-71. History gets a line above its list while something waits ("1 ride is only on this phone"), in place of the button that is always in its header. The page is not a tab (TS-07).
- **Code:** ui/src/routes/(offline)/rides/+page.svelte:234-252; ui/src/routes/(app)/history/+page.svelte:23-25
- **Resolution:** Built as written.
- **Screens:** [On this phone](screens/rides/README.md), [On this phone, a ride the server refused](screens/rides-refused/README.md), [On this phone, a ride the server keeps failing on](screens/rides-err-stuck/README.md), [On this phone, a refused ride still being recorded](screens/rides-err-open/README.md), [History](screens/history/README.md)

### TS-21

**History has two titles of one size, and its totals come after twenty rides** · hierarchy · this repository · **fixed**

- **Seen:** "History" and "Rides" are both 30 px. On a phone the totals by week and by month start under the twentieth ride, about 1,800 px down, and stand again under the older rides, where they are the same. In the tables the column Rides reads "1 ride", "4 rides".
- **Why it matters:** The second title says nothing the first does not. Who wants the week’s distance has to know that it is there.
- **Fix:** Make the h2 a section title (18 px) or drop it. On a phone put this week and this month as one line of figures above the list, with the tables behind "All totals". Leave them out of the older pages.
- **Code:** ui/src/routes/(app)/history/+page.svelte:38, :61-91
- **Resolution:** Built as written.
- **Screens:** [History](screens/history/README.md), [History, older rides](screens/history-older/README.md), [History, just after a ride is deleted](screens/history-deleted/README.md)

### TS-22

**Renaming a ride is a form that is always open, in the middle of the page** · consistency · this repository · **fixed**

- **Seen:** Between the track and the charts stands a card titled Name with a field labelled Name and a button Rename, then a lone Delete button. On a phone all of it is between the map and the first chart.
- **Why it matters:** DESIGN 4.1: editing a record is a sheet behind a link. Here a job done once per ride takes the best place on the page, and its label is said twice.
- **Fix:** Rename becomes a link in the title line that opens a sheet "Rename ride", with the route /history/[id]/rename behind it: FormFrame and savedAs, and lib/slots/Layout.svelte adds it to `drawer`. Delete goes to the end of the page as an outline button.
- **Code:** ui/src/routes/(app)/history/[id]/+page.svelte:87-132; ui/src/lib/slots/Layout.svelte (drawer)
- **Resolution:** Built as written.
- **Screens:** [A ride: route, map and charts](screens/ride-detail/README.md), [A ride: 163 km and a 90-character name](screens/ride-detail-long/README.md), [A ride: on a trainer](screens/ride-detail-static/README.md), [A ride: not finished](screens/ride-detail-open/README.md), [A ride: rename refused](screens/ride-detail-rename-refused/README.md), [A ride: renamed](screens/ride-detail-renamed/README.md)

### TS-23

**After a rename the name field is empty** · state · this repository · **fixed**

- **Seen:** The title changes to the new name and "Renamed." appears, but the field below is blank. Pressing Rename again answers "Enter a name".
- **Why it matters:** It reads as if the name had been lost.
- **Fix:** use:enhance resets the form after a success: pass update({ reset: false }). The sheet of TS-22 removes the case.
- **Code:** ui/src/routes/(app)/history/[id]/+page.svelte:93-96
- **Resolution:** Built as written.
- **Screens:** [A ride: renamed](screens/ride-detail-renamed/README.md)

### TS-24

**Nothing says that a ride was deleted** · state · this repository · **fixed**

- **Seen:** After Delete the person lands on History with the ride missing from the list. There is no toast and no line. The app has no toast of its own anywhere: a rename and a saved setting answer with a box in the page.
- **Why it matters:** DESIGN 8.1 gives the result of a write to a toast. For the one action that cannot be undone, the person has to look for what is not there.
- **Fix:** "Ride deleted" as a toast on History, naming the ride. It is shown only for the redirect to /history that the delete action gives: a redirect to /login means that nothing was deleted (KIT-66). A rename, a saved setting and a saved dashboard use the same toaster, after a success only.
- **Code:** ui/src/routes/(app)/history/[id]/+page.server.ts (the delete action redirects without a message)
- **Resolution:** Built as written, on tenant kit 1.7.0.
- **Screens:** [History, just after a ride is deleted](screens/history-deleted/README.md)

### TS-25

**The buttons of the delete dialog do not belong together on a phone** · visual · this repository · **fixed**

- **Seen:** Delete is 62 px wide at the left; Cancel under it has the full width.
- **Why it matters:** The action that was asked for looks like the lesser one, and the pair looks unfinished.
- **Fix:** Give the form inside the footer class="contents", so that both buttons are laid out by the footer.
- **Code:** ui/src/routes/(app)/history/[id]/+page.svelte:150-156
- **Resolution:** Built as written.
- **Screens:** [A ride: delete dialog](screens/ride-detail-delete/README.md) (phone-360-light, phone-390-dark, phone-390-light)

### TS-26

**The summary and the charts give different figures for one ride** · content · this repository · **fixed**

- **Seen:** Average speed 25.6 km/h in the summary and 25.0 under the chart. Cadence 84 average and 94 at most against 82 and 93. Power 155 and 267 W against 151 and 264. In imperial 15.1 against 14.7 mph.
- **Why it matters:** Riders compare these numbers, and nothing says that one leaves out the stops. A ride without stops agrees. DESIGN 11: one store defines a figure and screens never work it out again.
- **Fix:** Take the averages and maxima in the chart’s sentence from the summary of the API. Keep the lowest value, which only the chart has. Label the speed "Average, moving".
- **Code:** ui/src/lib/components/Chart.svelte:88-92 (summary computed from the drawn points)
- **Resolution:** Built as written.
- **Screens:** [A ride: route, map and charts](screens/ride-detail/README.md), [A ride: 163 km and a 90-character name](screens/ride-detail-long/README.md), [A ride, imperial units](screens/ride-detail-imperial/README.md)

### TS-27

**Start and end are marked in two ways** · consistency · this repository · **fixed**

- **Seen:** The drawn track says "Start: circle. End: square." and the map says "Start: filled dot. End: open dot." A rider meets the first during the ride and the second after it. The same page changes from one to the other when the tiles fail.
- **Why it matters:** Two legends for one idea have to be read each time.
- **Fix:** Use the circle and the square on the map as well, with one legend sentence.
- **Code:** ui/src/lib/components/TrackMap.svelte:111; ui/src/lib/components/TrackLine.svelte:30-39
- **Resolution:** Built as written.
- **Screens:** [Ride, recording a route: page 2, the track](screens/ride-route-track/README.md), [A ride: route, map and charts](screens/ride-detail/README.md), [A ride: the map tiles failed](screens/ride-detail-map-failed/README.md)

### TS-28

**A new rider cannot start until they confirm a wheel size, even for a ride by GPS** · usability · this repository · **fixed**

- **Seen:** Start is grey and a link says "Set your wheel size first". Settings already has 2105 in the field, in millimetres, and the rider has to press Save to confirm it. Nothing says where to find the number. A Route ride without a wheel sensor takes its speed from GPS and never uses it.
- **Why it matters:** The first ride needs a trip through Settings, for a value that the app has filled in.
- **Fix:** Ask on the ride screen, only for Static: "Wheel 2105 mm (700×25C). Use this / Change", with a short list of common tyre sizes. Route starts at once. The contract says the opposite: "Start is refused until then" (profile.proto, above wheel_confirmed). Owner question: may a Route ride start without a confirmed wheel, and may the ride screen take the confirmation?
- **Code:** ui/src/routes/(offline)/ride/+page.svelte:47, :235-240; ui/src/routes/(app)/settings/+page.svelte:74-92; proto/trackstand/v1/profile.proto:133
- **Resolution:** Built (owner, 2026-12-24). A static ride asks on the ride screen, with "Use this" and "Change"; a route ride starts at once. A route ride begun with no confirmed wheel size counts no wheel to its end, only GPS, and says so by the sensors: a distance from a wrong size would be wrong for good.
- **Screens:** [Ride, a new rider (no wheel size)](screens/ride-ready-new/README.md), [Settings](screens/settings/README.md)

### TS-29

**Refused settings do not say which field is meant** · content · this repository · **fixed**

- **Seen:** The box above the card lists "Enter a whole number from 100 to 230" and "Each zone must start above the one before", without the name of a field. It stands outside the card it belongs to, between two sections.
- **Why it matters:** There are ten number fields in a row. The person has to press the sentence to learn which one is meant.
- **Fix:** Start each line with the field: "Maximum heart rate: a whole number from 100 to 230". Draw the summary inside its card, under the heading, one for each card (TS-10).
- **Code:** ui/src/routes/(app)/settings/+page.svelte:76, :97, :143; ui/src/lib/slots/PrivacySection.svelte:28
- **Resolution:** Built as written.
- **Screens:** [Settings, values refused](screens/settings-refused/README.md), [Settings, wheel size out of range](screens/settings-err-wheel/README.md), [Settings, cues refused](screens/settings-err-cues/README.md), [Account, sharing privacy refused](screens/account-privacy-refused/README.md)

### TS-30

**Sharing privacy is on Account, and its answer is off the screen** · state · this repository · **fixed**

- **Seen:** The distances that hide a rider’s home are at the end of Account, under Change password. Settings, which holds everything else about rides, does not mention them. After Save the page loads again at its top, and "Saved." or the reason why not is 923 px down: below a phone screen, and below a window of 1280 by 800 too.
- **Why it matters:** It is the setting with the most at stake, in the place where fewest will look, and saving it seems to do nothing.
- **Fix:** Submit in place, with the answers of the cards in TS-10, a stale one included. That is built in any case. Then move the card to Settings as "Sharing", and link to it from the privacy sentence on the ride screen. It was put on Account on purpose (commit fc87079, "design § 9"). Owner question: may Sharing privacy move from Account to Settings?
- **Code:** ui/src/lib/slots/PrivacySection.svelte:17-28
- **Resolution:** Built (owner, 2026-12-24). The card is in Settings, and the sheet that makes a link leads to it. Its place on Account says where it is now.
- **Screens:** [Account](screens/account/README.md), [Account, sharing privacy refused](screens/account-privacy-refused/README.md), [Account, sharing privacy saved](screens/account-privacy-saved/README.md) (desktop-1280-light, phone-390-dark, phone-390-light), [Account, sharing privacy changed on another device first](screens/account-privacy-err-stale/README.md) (desktop-1280-light, phone-390-dark, phone-390-light), [Account, sharing privacy saved during a ride: the recording has stopped](screens/account-err-ride/README.md)

### TS-31

**Cue settings show intervals for cues that are off** · content · this repository · **fixed**

- **Seen:** Time is not ticked and "Time: every (minutes)" stands under it, ready to be filled. The sections are called Readout and "Readout says", and the zones need five numbers typed by hand or a button placed after them.
- **Why it matters:** The page is 2,694 px long on a phone, and part of it does nothing.
- **Fix:** Show an interval only while its cue is on, on the same line ("Every 10 minutes"). CSS alone can do it (:has(:checked)), so it works without JavaScript, and the action already keeps the interval of a cue that is off. Call the readout "Speak my figures". Put Set from maximum heart rate directly under that field.
- **Code:** ui/src/routes/(app)/settings/+page.svelte:95-122, :141-190
- **Resolution:** Built. An interval that was refused stays visible while its cue is off, because it still has to be corrected.
- **Screens:** [Settings](screens/settings/README.md), [Settings, values refused](screens/settings-refused/README.md), [Settings, cues refused](screens/settings-err-cues/README.md)

### TS-32

**The dashboard is edited as a list of buttons, without a view of it** · usability · this repository · **fixed**

- **Seen:** Each tile is a card with six buttons: 1×1, 2×1, 2×2, Earlier, Later, Remove. Six tiles make 36 buttons and 1,843 px on a phone. The codes are not explained, and the layout can only be seen by saving and going back to the ride.
- **Why it matters:** A rider has to work out a grid in their head from the words Earlier and Later.
- **Fix:** Show the page as it will look at the top, with example figures, and select a tile there to size, move or remove it in one row of controls. Name the sizes Small, Wide and Large.
- **Code:** ui/src/lib/ride/dashboard/DashboardEditor.svelte
- **Resolution:** Built, with the hint "Select a tile to size, move or remove it."
- **Screens:** [Edit dashboard, static rides](screens/dashboard-edit/README.md), [Edit dashboard, route rides with two pages](screens/dashboard-edit-route/README.md)

### TS-33

**Nothing shows which dashboard is being edited** · consistency · this repository · **fixed**

- **Seen:** "Static rides" and "Route rides" are two underlined links that look the same. The current one is marked for screen readers only; to the eye it is one grey line under the title.
- **Why it matters:** A rider can edit the wrong layout. DESIGN 1.2 and COMPONENTS 7: the chosen one of a set has a fill and a border.
- **Fix:** The kit’s Tabs look for links: the current one filled and bordered, both 44 px high.
- **Code:** ui/src/routes/(offline)/dashboard/edit/+page.svelte:92-95
- **Resolution:** Built as written.
- **Screens:** [Edit dashboard, static rides](screens/dashboard-edit/README.md), [Edit dashboard, route rides with two pages](screens/dashboard-edit-route/README.md), [Edit dashboard, settings changed on another device](screens/dashboard-edit-err-replaced/README.md)

### TS-34

**A finished shared ride still reads as live** · content · this repository · **fixed**

- **Seen:** Under "The ride has finished." the page keeps "shared while it is ridden", a card called Now with an age that goes on counting, and "Open dot: the rider, shown behind where they are."
- **Why it matters:** A follower reads three live statements and one that ends them.
- **Fix:** When finished: subtitle "Route ride, finished 10:12", card "Ride", no age. Under the map "Square: the last point shown. The rider may hide the start and the end." It must not say that the ride ended there: the end is cut off by the rider’s privacy distance, which can also be 0.
- **Code:** ui/src/routes/share/+page.svelte:86-106
- **Resolution:** Built with one more field of the API, GetSharedRideResponse.finished_at. An older API without it gives "finished" with no time.
- **Screens:** [A shared ride, finished](screens/share-finished/README.md)

### TS-35

**Live links cannot be told apart** · content · this repository · **fixed**

- **Seen:** Five links read "Figures only, ends 10:21" five times, each with its own Revoke. The refusal says "it has 5 live links, or it has finished" and leaves the choice to the rider: the API names the reason (too_many_shares, ride_finished), and the app’s own route drops the name.
- **Why it matters:** Who wants to stop one person has to stop them all, or guess.
- **Fix:** Say when each was made ("Made 09:21, figures only") and offer Revoke all from two links up. /api/shares passes the name of the refusal on, and each of the two gets its own sentence. While a row of the list says "Revoking", the server still counts that link, and the refusal for too many links reads "A link is still being revoked. Try again when it is gone from the list." Without such a row, when the server counts more links than the phone lists (TS-103): "This ride has 5 live links, and this phone lists 4 of them. Revoke one of these to make a new one." It does not say that nobody can open the other one, because the page cannot know that.
- **Code:** ui/src/lib/ride/ShareSheet.svelte:53, :146-152; ui/src/lib/ride/shares.ts:46 (409 is "refused"); ui/src/lib/server/json.ts:33-40 (answer)
- **Resolution:** Built. A finished ride says "A link can’t be made for this ride: it has finished."
- **Screens:** [Ride, five live links](screens/ride-share-err-limit/README.md), [Ride, a share link refused by the server](screens/ride-share-err-refused/README.md)

### TS-36

**It says "Recording as riley" when nothing is recording** · content · this repository · **fixed**

- **Seen:** The line stands under the title Ride before the start, after the end, over an unfinished ride and after a failed start. During a ride it repeats the title: "Recording", "Recording as riley".
- **Why it matters:** The word a rider looks for to know that the ride runs is on the screen when it does not.
- **Fix:** Before the start: "Signed in as riley", or nothing. During the ride: no line.
- **Code:** ui/src/routes/(offline)/ride/+page.svelte:167
- **Resolution:** Built as written.
- **Screens:** [Ride, before the start](screens/ride-ready/README.md), [Ride, before the start, sensors connected](screens/ride-ready-sensors/README.md), [Ride, a new rider (no wheel size)](screens/ride-ready-new/README.md), [Ride, just finished](screens/ride-finished/README.md), [Ride, one left unfinished](screens/ride-recovered/README.md), [Ride, Start while the phone’s storage refuses writes](screens/ride-err-start/README.md), [Ride, the phone’s storage fails during a recording](screens/ride-err-store-lost/README.md), [Ride, administrator](screens/ride-admin/README.md), [Ride, recording on a trainer: first screen](screens/ride-static/README.md)

### TS-37

**Empty lists do not lead to a first ride** · state · this repository · **fixed**

- **Seen:** History says "No rides yet. A ride you record is listed here once it is uploaded." and On this phone "No uploaded rides on this phone yet." Neither has a button. A new rider also reads "Every ride on this phone is uploaded.", with no ride there.
- **Why it matters:** DESIGN 6: an empty state is one sentence and the action that fills it.
- **Fix:** Add Start a ride to both. With no rides at all, On this phone needs one sentence and not two sections.
- **Code:** ui/src/routes/(app)/history/+page.svelte:30-35; ui/src/routes/(offline)/rides/+page.svelte:194-237
- **Resolution:** Built as written.
- **Screens:** [History, a new rider](screens/history-empty/README.md), [On this phone, a new rider](screens/rides-empty/README.md)

### TS-52

**The sync status sits on top of the page’s own button** · visual · kit · **fixed**

- **Seen:** In the header "Synced" ends at 64 px and the action of the page starts at 64 px: Add user on Users, On this phone on History. The two boxes touch, at the same right edge.
- **Why it matters:** They look like one control with two parts. "Synced" is also a bordered button of 48 px that says that there is nothing to do.
- **Fix:** 18 px under the header row, the space DESIGN 2 sets between blocks. While it says Synced the status is the ghost Button, 48 px high as before; it gets the border when something waits, was not accepted or needs a sign-in. COMPONENTS 19 says so.
- **Code:** ui/packages/tenant-kit-ui/src/lib/components/app-shell/app-shell.svelte:151; sync-status/SyncStatus.svelte; ui/design-system/COMPONENTS.md 19
- **Same cause as:** KIT-53
- **Resolution:** Came with tenant kit 1.7.0, whose own tests for it run in this app.
- **Screens:** [History](screens/history/README.md), [History, older rides](screens/history-older/README.md), [History, a new rider](screens/history-empty/README.md), [Users](screens/admin-users/README.md), [Toast: user disabled, with Undo](screens/admin-users-toast-disabled/README.md)

### TS-53

**The sync status opens a sheet over an empty page** · state · kit · **fixed**

- **Seen:** Tapping the status leaves the screen for /offline/sync. Behind the sheet there is no page and no title, also when it was tapped during a recording.
- **Why it matters:** A rider who checks the status loses the figures and has to find the ride again.
- **Fix:** SyncHost, which already holds the outbox and the store, renders the SyncSheet and hands `open(note?)` out with `sync`. SyncStatus takes an optional `onopen`; a plain click calls it in place of the link to the sync page only. "Sign in to sync" stays a link to /login. The href stays for a new tab and a direct visit, where the page shows the same sheet over the app's shell. The sheet closes when the store is left. The starter Layout slot passes the new value on; a tenant that does not change its slot keeps the link. The kit's own test must hold for both slots, so it checks the sheet and no longer the address. In trackstand: lib/slots/Layout.svelte passes the new `open` on to SyncStatus, or nothing changes.
- **Code:** ui/packages/tenant-kit-ui/src/lib/components/sync-status/SyncStatus.svelte; go/scaffold/templates/ui-offline/kit/ui/src/lib/offline/SyncHost.svelte.tmpl, client.ts.tmpl (Sync); routes/(offline)/offline/sync/+page.svelte.tmpl; ui-offline/kit/ui/e2e/offline.spec.ts.tmpl:158,196; ui/tenant/ui/src/lib/slots/Layout.svelte.tmpl; ui/design-system/COMPONENTS.md 19
- **Same cause as:** KIT-54
- **Resolution:** Came with tenant kit 1.7.0, with the app’s own part built.
- **Screens:** [Sync sheet, nothing waiting](screens/sync/README.md), [Sync sheet, a refused ride](screens/sync-refused/README.md), [Sync sheet, changes waiting for a connection](screens/sync-err-offline/README.md), [Sync sheet, a change the server keeps failing on](screens/sync-err-stuck/README.md), [Sync sheet during a ride, an update is ready](screens/sync-update-ready/README.md), [Sync sheet, after Update ready was pressed during a ride: the recording has stopped](screens/sync-err-ride/README.md)

### TS-54

**The sync sheet counts parts of a ride and warns without advice** · content · kit · **fixed**

- **Seen:** One refused ride is "6 not accepted" in the header and "Start ride, 6 changes" in the sheet, because a ride is sent in six parts. "The browser may remove unsent changes" stands on top without saying when or what to do.
- **Why it matters:** A rider with one problem reads six. The warning frightens and leaves it there.
- **Fix:** One number means one row. The status, the question before signing out and the sheet count the rows that the sheet lists: changes that share a group, a state and a refusal are one. OutboxStatus gets three optional numbers for it (waitingRows, refusedRows, stuckRows, plain numbers so that an unchanged status is not published again), and SyncStatus falls back to the counts it has. The Badge "N changes" goes. Discard asks "Discard Start ride?" and says below "6 parts of it are removed from this phone and will not be sent.", which also holds when other parts were sent already; a row of one keeps the sentence of today. "The browser may remove unsent changes" gets "Open the app with a connection to send them." only while something is waiting, since a refused change is not sent by a connection. COMPONENTS 19 (N is the number of rows) and P15 (Group, Storage not persisted, Discard) change; none of the three is an owner decision.
- **Code:** ui/packages/tenant-kit-ui/src/lib/offline/outbox.ts:16,212,226; components/sync-status/SyncStatus.svelte; patterns/SyncSheet.svelte; go/scaffold/templates/ui-offline/kit/ui/src/lib/offline/sign-out.ts.tmpl; ui/design-system/PATTERNS.md P15
- **Same cause as:** KIT-59
- **Resolution:** Came with tenant kit 1.7.0, whose own tests for it run in this app.
- **Screens:** [Sync sheet, a refused ride](screens/sync-refused/README.md), [On this phone, a ride the server refused](screens/rides-refused/README.md), [On this phone, a refused ride still being recorded](screens/rides-err-open/README.md), [Sync sheet, changes waiting for a connection](screens/sync-err-offline/README.md)

### TS-55

**Two filled buttons in the sync sheet** · visual · kit · **fixed**

- **Seen:** Try again and Done are both filled when a change is stuck.
- **Why it matters:** DESIGN 5: one primary action for a sheet.
- **Fix:** Try again becomes outline.
- **Code:** ui/packages/tenant-kit-ui/src/lib/patterns/SyncSheet.svelte
- **Same cause as:** KIT-28
- **Resolution:** Came with tenant kit 1.7.0, whose own tests for it run in this app.
- **Screens:** [Sync sheet, a change the server keeps failing on](screens/sync-err-stuck/README.md)

### TS-56

**"Sign in to sync" moves the ride down during a recording** · layout · kit · **fixed**

- **Seen:** When the session ends in the middle of a ride, the status becomes two lines of text ("Sign in after your ride. It’s saved on this phone.") and drops to a row of its own under the app name, at the right. The title and the figures move down by 47 px.
- **Why it matters:** The one message meant not to disturb a ride moves everything the rider looks at.
- **Fix:** With deferSignIn and `onopen` (KIT-54) the status keeps its size and place: a 48 px button with the icon and "Sign in to sync". It opens the sync sheet and hands it the sentence, which the sheet shows as its first line. The sheet has no link to sign in either: when the tenant stops passing deferSignIn, the status is the link to /login again. With deferSignIn and no `onopen` it stays as it is today, so that a tenant that does not change its slot keeps the sentence on the screen. In trackstand: the sentence is this app’s and stays in lib/slots/Layout.svelte, which passes `open` on (TS-53). On a phone during a ride this status is not drawn, and the icon button of TS-02 takes its place.
- **Code:** ui/packages/tenant-kit-ui/src/lib/components/sync-status/SyncStatus.svelte:41-49; patterns/SyncSheet.svelte; ui/design-system/COMPONENTS.md 19
- **Same cause as:** KIT-55
- **Resolution:** Came with tenant kit 1.7.0, with the app’s own part built.
- **Screens:** [Ride, the session ended during a recording](screens/ride-err-sign-in/README.md) (phone-390-dark, phone-390-light)

### TS-57

**The offline pages are bare** · visual · kit · **fixed**

- **Seen:** "You are offline" is a title over three bold words that are links. "Sign in needs a connection" has one, and no document title. When the browser gives the app no storage, /ride is one notice with Reload in the top corner, without a document title and without a heading (axe: serious and moderate). Without JavaScript the ride screen is a line of unstyled text against the corner of the window.
- **Why it matters:** These are the pages people meet when something is wrong, and they look like a fault themselves.
- **Fix:** The pages with JavaScript use ErrorScreen (KIT-03), which takes a list as well as one action and needs no server load. "You are offline": "These screens work without a connection.", then the entries as rows of 48 px with their icon and a chevron, in the list that is named "Available offline" today. "Sign in needs a connection": "Connect this device once to sign in.", then Try again. Storage that cannot be opened: "This screen can't open here", the sentence of KIT-52 for its reason (the one for blocked storage when there is none), and Reload. DESIGN 8.7 and P15 get this third title. The notice without JavaScript stays what the owner decided, one sentence and nothing else (DESIGN principle 4, P15): hooks.server.ts gives its paragraph the classes of the centred card. The titles stay as DESIGN 8.7 and P15 word them.
- **Code:** go/scaffold/templates/ui-offline/kit/ui/src/routes/offline/page/+page.svelte.tmpl; routes/(offline)/+layout.svelte.tmpl (no_identity, unavailable); go/scaffold/templates/ui/kit/ui/src/hooks.server.ts.tmpl:64
- **Same cause as:** KIT-56
- **Resolution:** Came with tenant kit 1.7.0, whose own tests for it run in this app.
- **Screens:** [You are offline](screens/offline-page/README.md), [Offline with no one signed in on this device](screens/offline-err-signed-out/README.md), [Ride, no JavaScript](screens/ride-nojs/README.md), [Ride, the browser gives the app no storage](screens/ride-err-storage/README.md)

### TS-58

**Sign in words its refusals unlike the design** · content · kit · **fixed**

- **Seen:** "The username or password is not right", "Too many attempts, try again later", "The app cannot be reached, try again".
- **Why it matters:** DESIGN 8.4 and 8.2 fix "Incorrect username or password" and "Too many attempts, try again in a minute". "Later" does not say when.
- **Fix:** The kit exports them once and the screens, the generated pages and errors.ts use them, telling offline from a server that fails as savedAs does. Where nothing was being saved (Sign in, Revoke, Disable): "No connection. Try again when you're back online." and "Something went wrong on our side. Try again in a moment." Adds these two to DESIGN 8.2.
- **Code:** ui/packages/tenant-kit-server/src/errors.ts:13; go/scaffold/templates/ui/kit/ui/src/routes/login/+page.server.ts.tmpl:74; ui/packages/tenant-kit-ui/src/lib/screens/AccountScreen.svelte:52
- **Same cause as:** KIT-11
- **Resolution:** Came with tenant kit 1.7.0, whose own tests for it run in this app.
- **Screens:** [Sign in, wrong password](screens/login-refused/README.md), [Sign in, too many attempts](screens/login-err-rate/README.md), [Sign in, the app cannot be reached](screens/login-err-unreachable/README.md)

### TS-59

**Blank fields on Sign in are refused by the browser** · state · kit · **fixed**

- **Seen:** Pressing Sign in with nothing typed shows the browser’s own bubble, "Please fill out this field."
- **Why it matters:** DESIGN 4.3 and 8.4: novalidate, and blank fields are refused on the field in the app’s words.
- **Fix:** novalidate on the three forms, each blank field refused under itself ("Enter your username", "Enter your password", "Enter a name").
- **Code:** ui/packages/tenant-kit-ui/src/lib/screens/LoginScreen.svelte; ui/packages/tenant-kit-ui/src/lib/screens/AccountScreen.svelte; go/scaffold/templates/ui/kit/ui/src/routes/(app)/account/tokens/new/+page.svelte.tmpl
- **Same cause as:** KIT-48
- **Resolution:** Came with tenant kit 1.7.0, whose own tests for it run in this app.
- **Screens:** [Sign in, both fields blank](screens/login-err-blank/README.md)

### TS-60

**Sign in clears the password when the connection was the problem** · usability · kit · **fixed**

- **Seen:** With the app unreachable, or after too many attempts, the username stays and the password is gone.
- **Why it matters:** DESIGN 8.2 keeps typed values when there is no connection. By the road the password has to be typed again for each try.
- **Fix:** LoginScreen takes keepPassword, which the generated page sets for every status but a wrong password.
- **Code:** ui/packages/tenant-kit-ui/src/lib/screens/LoginScreen.svelte; go/scaffold/templates/ui/kit/ui/src/routes/login/+page.svelte.tmpl
- **Same cause as:** KIT-49
- **Resolution:** Came with tenant kit 1.7.0, whose own tests for it run in this app.
- **Screens:** [Sign in, the app cannot be reached](screens/login-err-unreachable/README.md), [Sign in, too many attempts](screens/login-err-rate/README.md)

### TS-61

**Change password does not say which password is wrong** · content · kit · **fixed**

- **Seen:** "The current password is wrong, or the new one is not allowed" stands above three filled fields. The rule of 16 characters is nowhere on the card.
- **Why it matters:** The person has to guess which field to correct.
- **Fix:** Show the hint and check the length first with passwordProblem, as Reset password does. The refusal left is then the current password: "The current password is wrong", at that field. The hint goes while the field has the message that says the same (KIT-43).
- **Code:** ui/packages/tenant-kit-ui/src/lib/screens/AccountScreen.svelte; go/scaffold/templates/ui/kit/ui/src/routes/(app)/account/+page.server.ts.tmpl:76
- **Same cause as:** KIT-36
- **Resolution:** Came with tenant kit 1.7.0, whose own tests for it run in this app.
- **Screens:** [Account](screens/account/README.md), [Change password, wrong current password](screens/account-err-current/README.md)

### TS-62

**Refusals that belong to a field stand at the top of the form** · state · kit · **fixed**

- **Seen:** "That name is already taken" is above Username, which has no mark. "Another user already signs in with that subject" is above the subject in the same way.
- **Why it matters:** DESIGN 4.3: the message sits under the field, which is marked as refused.
- **Fix:** The three pages return the field with the message. "That username is already taken" under Username; the subject message under New subject; "Choose at least one scope" under the boxes of Scopes, in a new Fieldset component (legend, controls, hint and message, aria-describedby on the fieldset). An alert stays for what no field caused. A fieldset cannot take focus, so for Scopes the focus and the link of the summary go to its first checkbox. The package gets a NativeSelect in the same step, with the refused state of Input: COMPONENTS 2 leaves it to its first user, and all four tenants have styled one by hand, one of them without that state (happybabytracker HB-63).
- **Code:** go/scaffold/templates/ui-local/kit/ui/src/routes/(app)/admin/users/new/+page.server.ts.tmpl:62; tokens/new; relink
- **Same cause as:** KIT-35
- **Resolution:** Came with tenant kit 1.7.0, whose own tests for it run in this app.
- **Screens:** [Add user sheet, the username is taken](screens/admin-users-add-err-taken/README.md), [Change single sign-on sheet, refused](screens/admin-users-relink-err/README.md)

### TS-64

**A failed save on the Add user page is told in a toast that leaves** · state · kit · **fixed**

- **Seen:** In the sheet the reason stays above the fields. On the page it is a toast that is gone after some seconds, with nothing left on the page.
- **Why it matters:** Who looks away does not know why the user is not there.
- **Fix:** FormFrame, as a page, registers itself the way FormSheet does and shows the same alert above the form, "Couldn't save." and the reason; the submit button is the retry, and the alert goes at the next submit. That is what PATTERNS P1 has for the page. A failure that has a place on the page is said there (KIT-33 for Disable); only a failed Undo has none, and it moves to toast.failure, whose "Try again" posts the Undo again. DESIGN 4.3 gets that wording in place of "only when no sheet is open". When a sheet over such a page closes, the page is registered again: registerSheet holds one value today and lets it go with the sheet.
- **Code:** ui/packages/tenant-kit-ui/src/lib/patterns/drawer.ts:182; ui/packages/tenant-kit-ui/src/lib/patterns/drawer.ts (registerSheet)
- **Same cause as:** KIT-38
- **Resolution:** Came with tenant kit 1.7.0, whose own tests for it run in this app.
- **Screens:** [Add user page, the server fails: a toast (simulated)](screens/admin-users-add-page-err-failed/README.md)

### TS-65

**Account offers to link single sign-on right after linking it** · content · kit · **fixed**

- **Seen:** "Your account is linked to single sign-on." stands above a button Link single sign-on and the text that invites to it.
- **Why it matters:** The two contradict each other.
- **Fix:** The card has two states. Linked: "This account is linked to single sign-on." and no button. Not linked: the text and the button. The page needs to know which: a new field sso_linked on the session answer (tenantkit.identity.v1.User, additive).
- **Code:** ui/packages/tenant-kit-ui/src/lib/patterns/SsoSection.svelte; go/scaffold/templates/ui/kit/ui/src/routes/(app)/account/+page.server.ts.tmpl:47
- **Same cause as:** KIT-41
- **Resolution:** Came with tenant kit 1.7.0, whose own tests for it run in this app.
- **Screens:** [Account, single sign-on linked](screens/account-sso-linked/README.md)

### TS-72

**A second tap on Save or Delete gets an answer that is not true** · state · this repository · **fixed**

- **Seen:** Tried with the answer held back by 1.5 s. Two taps on Save in Settings send two requests. The change is stored, and the page says "Your settings were changed on another device. Those are shown now." Sharing privacy does the same. Two taps on Delete delete the ride and end on a bare page, "404 That no longer exists". Start and Share this ride make one ride and one link; the second tap on Finish is in TS-04.
- **Why it matters:** On a slow line a second tap is normal. The rider looks for a change that nobody made, or fears that something else is gone.
- **Fix:** The kit’s `once` (KIT-61) around the submit of these forms, which TS-10, TS-12 and TS-30 send in place anyway. A change that was really made on another device is answered as in TS-10. The delete action takes "not found" as done and goes to History, with the toast of TS-24.
- **Code:** ui/src/routes/(app)/settings/+page.svelte:55-141; ui/src/lib/slots/PrivacySection.svelte:17; ui/src/routes/(app)/history/[id]/+page.server.ts:84-95
- **Same cause as:** KIT-61
- **Resolution:** Built as written, on tenant kit 1.7.0.
- **Screens:** [Settings, Save tapped twice while the answer is held back](screens/settings-err-twice/README.md), [A ride: Delete tapped twice while the answer is held back](screens/ride-detail-err-delete-twice/README.md)

### TS-79

**The error summary is drawn unlike the design** · consistency · kit · **fixed**

- **Seen:** The words are the design’s, "Check the fields with a message." The look is not: red text in a red border, where DESIGN 8.1 has a 1.5 px border and text in --foreground.
- **Why it matters:** Two alert styles for one meaning. Red marks destructive actions everywhere else.
- **Fix:** Default title "Check the fields with a message." and the Alert look; only the field messages stay --destructive.
- **Code:** ui/packages/tenant-kit-ui/src/lib/components/form-error-summary/form-error-summary.svelte
- **Same cause as:** KIT-10
- **Resolution:** Came with tenant kit 1.7.0, whose own tests for it run in this app.
- **Screens:** [Settings, values refused](screens/settings-refused/README.md), [Settings, wheel size out of range](screens/settings-err-wheel/README.md), [Settings, cues refused](screens/settings-err-cues/README.md), [Account, sharing privacy refused](screens/account-privacy-refused/README.md)

### TS-80

**Actions change their name between the button and the form** · content · kit · **fixed**

- **Seen:** "Add user" opens "Add user" and submits "Create user". "Reset password" submits "Set password".
- **Why it matters:** The person checks twice that the button does what they came for.
- **Fix:** One name each. "Add user" opens "Add user" and submits "Add user". "Create token" opens "Create token" and submits "Create token". "Reset password" submits "Reset password" (SetPasswordForm takes the label). Listed in the release notes as deliberate renames. The default label of SetPasswordForm stays "Set password", which is right under "Set your password"; only the Reset password page passes its own.
- **Code:** go/scaffold/templates/ui-local/kit/ui/src/routes/(app)/admin/users/new/+page.svelte.tmpl; ui/packages/tenant-kit-ui/src/lib/patterns/SetPasswordForm.svelte
- **Same cause as:** KIT-12
- **Resolution:** Came with tenant kit 1.7.0, whose own tests for it run in this app.
- **Screens:** [Add user sheet](screens/admin-users-add/README.md), [Add user sheet, refused](screens/admin-users-add-refused/README.md), [Add user sheet, the username is taken](screens/admin-users-add-err-taken/README.md), [Add user sheet, the passwords differ](screens/admin-users-add-err-mismatch/README.md), [Add user sheet, the server fails (simulated)](screens/admin-users-add-err-failed/README.md), [Add user, as a page (no-JS route)](screens/admin-users-add-page/README.md), [Reset password sheet](screens/admin-users-password/README.md), [Reset password sheet, too short](screens/admin-users-password-err/README.md)

### TS-81

**The sheet title and the Close button are not on one line** · visual · kit · **fixed**

- **Seen:** The title is centred 53 px from the top edge of the sheet and Close 33 px. On the Roles sheet of a user it is 42 and 33 px.
- **Why it matters:** It reads as a mistake at the first thing the person looks at.
- **Fix:** Close is centred on the 48 px header block: level with a one-line title, and between the lines of a title with a second line.
- **Code:** ui/packages/tenant-kit-ui/src/lib/components/sheet/sheet-content.svelte
- **Same cause as:** KIT-13
- **Resolution:** Came with tenant kit 1.7.0, whose own tests for it run in this app.
- **Screens:** [More sheet](screens/more-sheet/README.md), [More sheet, administrator](screens/more-sheet-admin/README.md), [Change theme sheet](screens/theme-sheet/README.md), [Sync sheet, nothing waiting](screens/sync/README.md), [Sync sheet, a refused ride](screens/sync-refused/README.md), [Sync sheet, changes waiting for a connection](screens/sync-err-offline/README.md), [Sync sheet, a change the server keeps failing on](screens/sync-err-stuck/README.md), [Sync sheet during a ride, an update is ready](screens/sync-update-ready/README.md), [Sync sheet, after Update ready was pressed during a ride: the recording has stopped](screens/sync-err-ride/README.md), [Add user sheet](screens/admin-users-add/README.md), [Add user sheet, refused](screens/admin-users-add-refused/README.md), [Add user sheet, the username is taken](screens/admin-users-add-err-taken/README.md), [Add user sheet, the passwords differ](screens/admin-users-add-err-mismatch/README.md), [Add user sheet, the server fails (simulated)](screens/admin-users-add-err-failed/README.md), [Roles sheet of a user](screens/admin-users-roles/README.md), [Role removal refused: the last administrator](screens/admin-users-err-roles/README.md), [Reset password sheet](screens/admin-users-password/README.md), [Reset password sheet, too short](screens/admin-users-password-err/README.md), [Change single sign-on sheet](screens/admin-users-relink/README.md), [Change single sign-on sheet, refused](screens/admin-users-relink-err/README.md)

### TS-82

**Page titles sit at different heights** · consistency · kit · **fixed**

- **Seen:** The titles of Users and History start at 75 px, those of Ride, Settings, On this phone, Roles and Account at 64 px.
- **Why it matters:** The title jumps as the person moves between pages.
- **Fix:** Title and action share a row, centred on each other; the description goes under both, over the full width. The action drops below only when the two do not fit on one line (Access tokens at 360 px).
- **Code:** ui/packages/tenant-kit-ui/src/lib/components/page-header/page-header.svelte
- **Same cause as:** KIT-15
- **Resolution:** Came with tenant kit 1.7.0, whose own tests for it run in this app.
- **Screens:** [Users](screens/admin-users/README.md), [Toast: user disabled, with Undo](screens/admin-users-toast-disabled/README.md), [Toast: after Undo](screens/admin-users-toast-undone/README.md), [Toast: user added (answer simulated)](screens/admin-users-toast-added/README.md), [Toast: single sign-on unlinked (answer simulated)](screens/admin-users-toast-unlinked/README.md), [Toast: single sign-on changed (answer simulated)](screens/admin-users-toast-relinked/README.md), [Toast: password reset (answer simulated)](screens/admin-users-toast-password/README.md), [Disable refused: the last administrator](screens/admin-users-err-lockout/README.md), [Disable, the app cannot be reached](screens/admin-users-err-unreachable/README.md), [History](screens/history/README.md), [History, older rides](screens/history-older/README.md), [History, a new rider](screens/history-empty/README.md), [History, just after a ride is deleted](screens/history-deleted/README.md)

### TS-83

**The space under the page header is twice the rhythm** · layout · kit · **fixed**

- **Seen:** 40 px separate the title of Users from its table, where History, Settings and On this phone have 24 px. On Account 40 px lie between the line under the title and the first card.
- **Why it matters:** A phone loses a row of content on every page.
- **Fix:** The header gives 18 px to what follows, once: screens add no gap of their own. With a rule: 18 px above it and 18 px below.
- **Code:** ui/packages/tenant-kit-ui/src/lib/components/page-header/page-header.svelte
- **Same cause as:** KIT-16
- **Resolution:** Came with tenant kit 1.7.0, whose own tests for it run in this app.
- **Screens:** [Users](screens/admin-users/README.md), [Toast: user disabled, with Undo](screens/admin-users-toast-disabled/README.md), [Toast: after Undo](screens/admin-users-toast-undone/README.md), [Toast: user added (answer simulated)](screens/admin-users-toast-added/README.md), [Toast: single sign-on unlinked (answer simulated)](screens/admin-users-toast-unlinked/README.md), [Toast: single sign-on changed (answer simulated)](screens/admin-users-toast-relinked/README.md), [Toast: password reset (answer simulated)](screens/admin-users-toast-password/README.md), [Disable refused: the last administrator](screens/admin-users-err-lockout/README.md), [Disable, the app cannot be reached](screens/admin-users-err-unreachable/README.md), [Account](screens/account/README.md), [Change password, wrong current password](screens/account-err-current/README.md), [Change password, the two do not match](screens/account-err-mismatch/README.md), [Change password, saved (answer simulated)](screens/account-saved/README.md)

### TS-84

**A user with no role shows an empty cell** · content · kit · **fixed**

- **Seen:** Four of nine people have nothing under Roles, and "Active" is repeated down the list.
- **Why it matters:** Blank can mean "none" or "not loaded". The badge that matters, Disabled, is the odd one out among identical pills.
- **Fix:** Say "No roles", and show a badge only for Disabled.
- **Code:** ui/packages/tenant-kit-ui/src/lib/screens/UsersScreen.svelte
- **Same cause as:** KIT-17
- **Resolution:** Came with tenant kit 1.7.0, whose own tests for it run in this app.
- **Screens:** [Users](screens/admin-users/README.md), [Toast: user disabled, with Undo](screens/admin-users-toast-disabled/README.md), [Toast: after Undo](screens/admin-users-toast-undone/README.md), [Toast: user added (answer simulated)](screens/admin-users-toast-added/README.md), [Toast: single sign-on unlinked (answer simulated)](screens/admin-users-toast-unlinked/README.md), [Toast: single sign-on changed (answer simulated)](screens/admin-users-toast-relinked/README.md), [Toast: password reset (answer simulated)](screens/admin-users-toast-password/README.md), [Disable refused: the last administrator](screens/admin-users-err-lockout/README.md), [Disable, the app cannot be reached](screens/admin-users-err-unreachable/README.md)

### TS-85

**Roles nests cards inside a table, and the names do not line up** · visual · kit · **fixed**

- **Seen:** "admin" and "rider" stand against the hairline above them, and the card with their permissions starts below it, a border inside the table.
- **Why it matters:** The pairing of name and permissions takes a second look.
- **Fix:** One card with a row per role, as on Users (KIT-01): each row is a native disclosure whose summary is the name (15/600) with the count as a muted note, and the permissions are inside.
- **Code:** ui/packages/tenant-kit-ui/src/lib/screens/RolesScreen.svelte
- **Same cause as:** KIT-19
- **Resolution:** Came with tenant kit 1.7.0, whose own tests for it run in this app.
- **Screens:** [Roles](screens/admin-roles/README.md)

### TS-86

**Two styles of label for one kind of group** · consistency · kit · **fixed**

- **Seen:** "Roles" in Add user is 600 and dark. "Theme" in Change theme, "Kind of ride" and "Distances and speeds in" are 400 and muted, the last one beside the bold labels of its neighbours.
- **Why it matters:** The weaker label reads as a note, not as the question.
- **Fix:** The Fieldset of KIT-35 draws every group's legend in the label style; RadioGroup uses it. ThemeSheet hides its legend, which repeats the title. Changes COMPONENTS section 3.
- **Code:** ui/packages/tenant-kit-ui/src/lib/components/radio-group/radio-group.svelte
- **Same cause as:** KIT-20
- **Resolution:** Came with tenant kit 1.7.0, whose own tests for it run in this app.
- **Screens:** [Change theme sheet](screens/theme-sheet/README.md), [Ride, before the start](screens/ride-ready/README.md), [Settings](screens/settings/README.md)

### TS-87

**Reset password lays its buttons out unlike other sheets** · consistency · kit · **fixed**

- **Seen:** "Set password" is 358 by 52 px over a Cancel of 358 by 56 px. Add user has two buttons of 175 by 56 px side by side.
- **Why it matters:** Muscle memory for "primary left, Cancel right" fails here.
- **Fix:** SetPasswordForm takes the footer (submit label, cancel) and uses the shared FormActions.
- **Code:** go/scaffold/templates/ui-local/kit/ui/src/routes/(app)/admin/users/[id]/password/+page.svelte.tmpl
- **Same cause as:** KIT-21
- **Resolution:** Came with tenant kit 1.7.0, whose own tests for it run in this app.
- **Screens:** [Reset password sheet](screens/admin-users-password/README.md), [Reset password sheet, too short](screens/admin-users-password-err/README.md)

### TS-88

**Add user checks one field at a time** · state · kit · **fixed**

- **Seen:** An empty form sent marks only the password. The blank username is refused after the next try.
- **Why it matters:** Two rounds to learn what one could have said.
- **Fix:** Check every field before sending, on the client and on the server; show every message and focus the first refused field, as PATTERNS P1 has it.
- **Code:** go/scaffold/templates/ui-local/kit/ui/src/routes/(app)/admin/users/new/+page.svelte.tmpl
- **Same cause as:** KIT-22
- **Resolution:** Came with tenant kit 1.7.0, whose own tests for it run in this app.
- **Screens:** [Add user sheet, refused](screens/admin-users-add-refused/README.md)

### TS-89

**The pages of the app come after the ones of the kit** · consistency · kit · **fixed**

- **Seen:** Ride, History, On this phone and Settings stand under Account, and for an administrator under Users and Roles too.
- **Why it matters:** The pages used daily are under the ones used once a year.
- **Fix:** Order: the tenant's entries, then Account, Access tokens, Users, Roles, then Change theme and Sign out. DESIGN 3.1 describes the present order without marking it as an owner decision, so the text changes with it. NavEntry gets an optional permission. The two generated layouts leave out an entry whose permission the person does not have, before they hand the entries to the slot, as DESIGN 3.1 asks: (app) takes the permissions from its server load, (offline) from the identity on the device. In trackstand: Ride, History and Settings become tabs (TS-07), so on a phone only On this phone is left to order.
- **Code:** go/scaffold/templates/ui/kit/ui/src/routes/(app)/+layout.svelte.tmpl; go/scaffold/templates/ui/kit/ui/src/routes/(app)/+layout.server.ts.tmpl, ui-offline/kit/ui/src/routes/(offline)/+layout.svelte.tmpl
- **Same cause as:** KIT-25
- **Resolution:** Came with tenant kit 1.7.0, with the app’s own part built.
- **Screens:** [More sheet](screens/more-sheet/README.md), [More sheet, administrator](screens/more-sheet-admin/README.md), [Home](screens/home/README.md) (desktop-1280-dark, desktop-1280-light, desktop-1920-light, tablet-768-light), [Home, administrator](screens/home-admin/README.md) (desktop-1280-dark, desktop-1280-light, desktop-1920-light, tablet-768-light), [Users](screens/admin-users/README.md) (desktop-1280-dark, desktop-1280-light, desktop-1920-light, tablet-768-light)

### TS-90

**On a phone no tab is marked as the current one** · accessibility · kit · **fixed**

- **Seen:** More is the only tab, and it is drawn muted on every page, also on the pages of its own sheet: Ride, History, Settings, Account.
- **Why it matters:** The bar never says where the person is. Once there are tabs, colour alone would mark them (principle 2).
- **Fix:** The icon of the current tab sits in a pill with the selected look of KIT-04 (56 by 28 px, --accent, 1 px --primary). More is marked in the same way when the current entry is in its sheet, and gets aria-current="true"; its name stays "More". Changes the current item of DESIGN 3.1 and the Tab bar row of COMPONENTS 10.
- **Code:** ui/packages/tenant-kit-ui/src/lib/components/app-shell/app-shell.svelte:187
- **Same cause as:** KIT-31
- **Resolution:** Came with tenant kit 1.7.0, whose own tests for it run in this app.
- **Screens:** [Ride, before the start](screens/ride-ready/README.md) (phone-360-light, phone-390-dark, phone-390-light), [History](screens/history/README.md) (phone-360-light, phone-390-dark, phone-390-light, reflow-320-light), [On this phone](screens/rides/README.md) (phone-360-light, phone-390-dark, phone-390-light), [Settings](screens/settings/README.md) (phone-360-light, phone-390-dark, phone-390-light, reflow-320-light), [Account](screens/account/README.md) (phone-360-light, phone-390-dark, phone-390-light), [Users](screens/admin-users/README.md) (phone-360-light, phone-390-dark, phone-390-light)

### TS-92

**Several outcomes are not told, or not like the rest** · consistency · kit · **fixed**

- **Seen:** A changed password is told in the card and not in a toast. Add user, opened as a page, goes back to the list without a word (read in the code).
- **Why it matters:** The person learns one place for "it worked" and has to look in another.
- **Fix:** Toasts "{name} revoked" and "Password changed". savedAs toasts after the redirect when it runs on a page. Without JavaScript (a post without the header x-sveltekit-action, which every enhanced post carries) the redirect says which save it was (?saved=added, a fixed list, never text from the address) and Users shows that sentence as it does for Unlink; a post with JavaScript gets the plain redirect, so nothing is said twice. Change password keeps its line in the page without JavaScript, and Access tokens gets one for Revoke, whose answer it ignores today. A sheet that cannot open because the request failed or the server answered 500 or more, keeps the page and says so in a toast with Try again, in the sentences of KIT-11: DrawerHost serves every link of the page and has no place beside one. Today it goes to the address, which shows an error page (glpbuddy GB-04). A redirect, a 403 and a 404 are still followed.
- **Code:** ui/packages/tenant-kit-ui/src/lib/patterns/drawer.ts (savedAs); ui/packages/tenant-kit-ui/src/lib/screens/UsersScreen.svelte, AccessTokensScreen.svelte, AccountScreen.svelte; go/scaffold/templates/ui*/kit/ui/src/routes/(app)/admin/users (page, new, [id]/password, [id]/relink), account/tokens; ui/packages/tenant-kit-ui/src/lib/patterns/DrawerHost.svelte:31
- **Same cause as:** KIT-34
- **Resolution:** Came with tenant kit 1.7.0, whose own tests for it run in this app.
- **Screens:** [Change password, saved (answer simulated)](screens/account-saved/README.md), [Add user, as a page (no-JS route)](screens/admin-users-add-page/README.md)

### TS-93

**One thing has several names** · consistency · kit · **fixed**

- **Seen:** The button on Sign in reads "Sign in with SSO". Account and Users say "single sign-on".
- **Why it matters:** A person learns a word on one screen and does not find it on the next.
- **Fix:** "Repeat the password" where there is one password, "Repeat the new password" where there is a current one. "Sign in with single sign-on" on the sign-in button.
- **Code:** ui/packages/tenant-kit-ui/src/lib/patterns/SetPasswordForm.svelte; ui/packages/tenant-kit-ui/src/lib/screens/LoginScreen.svelte:75
- **Same cause as:** KIT-37
- **Resolution:** Came with tenant kit 1.7.0, whose own tests for it run in this app.
- **Screens:** [Sign in](screens/login/README.md), [Sign in, wrong password](screens/login-refused/README.md), [Sign in, the app cannot be reached](screens/login-err-unreachable/README.md), [Sign in, single sign-on needs linking first](screens/login-err-sso/README.md), [Sign in, too many attempts](screens/login-err-rate/README.md), [Sign in, both fields blank](screens/login-err-blank/README.md), [Sign out during a ride, with nothing waiting to be sent: what the rider sees](screens/sign-out-err-ride/README.md)

### TS-94

**A field says its rule twice when it is broken** · consistency · kit · **fixed**

- **Seen:** "At least 16 characters" and, right under it, "Use at least 16 characters".
- **Why it matters:** The eye has to compare two lines to learn that they are one.
- **Fix:** The kit's password fields leave their hint out while the field has the message that says the same rule: in SetPasswordForm, in Add user, and in Change password once it has the hint of KIT-36. Field itself stays as it is, with both lines: elsewhere the hint says something that the message does not, such as a unit or a time zone (glpbuddy), and must stay while a person corrects the value. The date of the sample loses its hint with KIT-44.
- **Code:** ui/packages/tenant-kit-ui/src/lib/patterns/SetPasswordForm.svelte:63; go/scaffold/templates/ui-local/kit/ui/src/routes/(app)/admin/users/new/+page.svelte.tmpl:72
- **Same cause as:** KIT-43
- **Resolution:** Came with tenant kit 1.7.0, whose own tests for it run in this app.
- **Screens:** [Reset password sheet, too short](screens/admin-users-password-err/README.md), [Add user sheet, refused](screens/admin-users-add-refused/README.md)

### TS-95

**Buttons change sides between dialogs and sheets** · consistency · kit · **fixed**

- **Seen:** From 640 px a dialog has Cancel left and its action right: Unlink, Delete, Delete from this phone. In every sheet the action is on the left, and in a dialog on a phone it comes first.
- **Why it matters:** The place learned for "do it" is "leave it" in the next box.
- **Fix:** The action first and Cancel second everywhere, in the source order too, as PATTERNS P2 lists them. The component puts the focus on Cancel when a destructive dialog opens; today it is on the dialog's box. In trackstand: its own two dialogs have Cancel first in the source, history/[id]/+page.svelte:150 and (offline)/rides/+page.svelte:264. They change with the upgrade, or Cancel would come first at every width.
- **Code:** ui/packages/tenant-kit-ui/src/lib/components/alert-dialog/alert-dialog-footer.svelte:16; ui/packages/tenant-kit-ui/src/lib/components/dialog/dialog-footer.svelte:16
- **Same cause as:** KIT-45
- **Resolution:** Came with tenant kit 1.7.0, with the app’s own part built.
- **Screens:** [Unlink single sign-on dialog](screens/admin-users-unlink/README.md) (desktop-1280-dark, desktop-1280-light, desktop-1920-light, tablet-768-light), [On this phone, delete dialog](screens/rides-delete/README.md) (desktop-1280-dark, desktop-1280-light, desktop-1920-light, tablet-768-light), [A ride: delete dialog](screens/ride-detail-delete/README.md) (desktop-1280-dark, desktop-1280-light, desktop-1920-light, tablet-768-light)

### TS-96

**Words from the code on people’s screens** · content · kit · **fixed**

- **Seen:** "The provider’s subject for the person: their sso-sub" under New subject, and "Roles are defined in code; this list is read-only." on Roles.
- **Why it matters:** The administrator has to know how the kit is built to fill in a field.
- **Fix:** "The id your sign-in provider gives this person (its sso-sub claim)" keeps the term an administrator needs to look up. Roles: "Roles come with the app and cannot be changed here." Scopes keep their code, because a script needs it; a sentence beside it waits for KIT-32.
- **Code:** go/scaffold/templates/ui-sso/kit/ui/src/routes/(app)/admin/users/[id]/relink/+page.svelte.tmpl; ui/packages/tenant-kit-ui/src/lib/screens/RolesScreen.svelte
- **Same cause as:** KIT-46
- **Resolution:** Came with tenant kit 1.7.0, whose own tests for it run in this app.
- **Screens:** [Change single sign-on sheet](screens/admin-users-relink/README.md), [Change single sign-on sheet, refused](screens/admin-users-relink-err/README.md), [Roles](screens/admin-roles/README.md)

### TS-97

**A refusal kept in the sync sheet is shown as a code** · content · kit · **fixed**

- **Seen:** "This couldn’t be saved to your account: invalid_argument (settings.wheel_mm)."
- **Why it matters:** The rider has to decide whether to discard a ride from a string they cannot read.
- **Fix:** Let a tenant give a sentence for each refusal, as it gives display names for methods, and fall back to the code.
- **Code:** ui/packages/tenant-kit-ui/src/lib/patterns/SyncSheet.svelte
- **Same cause as:** KIT-47
- **Resolution:** Built with tenant kit 1.9.0: the app has a sentence for each refusal its server names. That includes a value that the server’s validation rules refuse, which kit 1.10.0 names: "Something in it is not allowed".
- **Screens:** [Sync sheet, a refused ride](screens/sync-refused/README.md)

### TS-98

**The installed app, opened without a connection, starts one tap away from the ride** · usability · kit · **fixed**

- **Seen:** The manifest starts at "/", which needs the server. Without a connection it becomes "You are offline" with links to the screens that work, Ride among them. Read in the code; the picture is of the page it ends on.
- **Why it matters:** The ride screen exists for exactly this moment, and it starts with a detour.
- **Fix:** lib/offline/app.ts, the tenant's file with the name on the device, may export `startUrl`; the manifest uses it and falls back to "/". The manifest also gets `id: "/"` in the same change: without one the start address is the identity of the app, and a new start address would make the browser see another app beside the installed one. The generated route imports the file as a namespace and reads it through a type with an optional startUrl, so that a tenant without the export still builds. The starter file has the export, commented. Whether an app that is installed already takes the new address up is up to the browser; nothing is promised for it. In trackstand: startUrl is "/ride". A person who only administers lands there too and finds the link to Users of TS-09.
- **Code:** go/scaffold/templates/ui-offline/kit/ui/src/routes/manifest.webmanifest/+server.ts.tmpl:12; ui-offline/tenant/ui/src/lib/offline/app.ts.tmpl; ui-offline/kit/ui/src/service-worker/kit.ts.tmpl:62
- **Same cause as:** KIT-60
- **Resolution:** Built: the installed app opens on Ride, also without a connection.
- **Screens:** [You are offline](screens/offline-page/README.md)

### TS-99

**Refused forms have no summary** · consistency · kit · **fixed**

- **Seen:** Add user, Reset password and Change password show a message under one field and nothing above the form.
- **Why it matters:** Without JavaScript the page comes back at its top, and nothing there says that the form was refused.
- **Fix:** FormErrorSummary above the fields of the kit's form pages and of Change password, with the wording and look of KIT-10. Focus goes to the first refused field (PATTERNS P1): the summary takes it only when none of its errors names a field, and role="alert" announces it either way. COMPONENTS 2 ("that takes focus") changes with it. The fields of these forms get an id, which the summary links to. A new refusal clears an older "Couldn't save" alert, in FormSheet and FormFrame. The summary itself moves the focus, to the first field that its errors name, so a form that uses it gets this without code of its own.
- **Code:** go/scaffold/templates/ui-local/kit/ui/src/routes/(app)/admin/users/new/+page.svelte.tmpl; ui/packages/tenant-kit-ui/src/lib/patterns/SetPasswordForm.svelte; ui/packages/tenant-kit-ui/src/lib/screens/AccountScreen.svelte; ui/packages/tenant-kit-ui/src/lib/components/form-error-summary/form-error-summary.svelte
- **Same cause as:** KIT-50
- **Resolution:** Came with tenant kit 1.7.0, whose own tests for it run in this app.
- **Screens:** [Add user sheet, refused](screens/admin-users-add-refused/README.md), [Add user sheet, the passwords differ](screens/admin-users-add-err-mismatch/README.md), [Reset password sheet, too short](screens/admin-users-password-err/README.md), [Change password, the two do not match](screens/account-err-mismatch/README.md)

### TS-101

**Account does not show where the person is signed in** · redundancy · kit · **fixed**

- **Seen:** The API lists a person’s sessions and ends one, and Account has no such section. Here a session lasts 30 days from its last use.
- **Why it matters:** A rider who loses the phone cannot see that it is still signed in, or end that alone; only a new password does.
- **Fix:** A `DevicesSection` in the package, taken from happybabytracker, whose page spec fixes its words: the title "Signed-in devices"; "Each row is a device or browser where you’re signed in. Signing one out ends that session only."; a row per session with the device, the Badge "This device" with "Active now", or "Last active 3 hours ago" and Sign out; "Sign out all other devices", which opens a second step that names the number, says that this device stays signed in, and works without JavaScript; "No other devices are signed in."; the toasts "Signed out {device}" and "Signed out of all other devices". One line is added: the API moves last_seen_at only for a sliding session, so when it equals created_at the row says "Signed in 3 hours ago". When the list cannot be read the section says so and the rest of Account stays. A generated file exports it as an account section with its load and its two actions; the starter slots/account.ts lists it. An app adds one line; the two that have a list of their own replace it with that line, and for the others it stays their choice. In trackstand: slots/account.ts lists the section. Owner question: does this app take the kit’s list of signed-in devices?
- **Code:** ui/packages/tenant-kit-ui/src/lib/patterns/ (new); go/scaffold/templates/ui/kit/ui/src/lib/devices-section.ts.tmpl (new); ui/tenant/ui/src/lib/slots/account.ts.tmpl; proto/tenantkit/identity/v1/session.proto:39,45
- **Same cause as:** KIT-63
- **Resolution:** Built with the kit’s list (owner, 2026-12-24).
- **Screens:** [Account](screens/account/README.md)

### TS-107

**The text in charts and on the small map is smaller than the design allows** · accessibility · this repository · **fixed**

- **Seen:** Missed by the audit and found in the pictures of the second round. The axis labels are written as 11 units of a drawing 360 units wide, so at 390 px they are about 10 px high. The design allows 11 px for the numbers of an axis and 12 px for all other text. In a small dashboard tile the north mark and the scale of the track are about 4 px.
- **Why it matters:** The figures of a chart cannot be read without zooming, and the scale of the small map not at all.
- **Fix:** The labels stand beside the drawing as text of the page, which the drawing cannot shrink, at 12 px. A tile that is too small for the north mark and the scale leaves them out.
- **Code:** ui/src/lib/components/Chart.svelte; ui/src/lib/components/TrackLine.svelte
- **Resolution:** Built as written. The labels are 12 px at every width from 320 to 1280 px, and 24 px with 200 % text; before, they were 7.9 px at 320 px and 10.0 px at 390 px. The track has them too, and a small tile leaves out north and the scale. With 200 % text on a narrow phone those two can touch the drawn track.
- **Screens:** [A ride: route, map and charts](screens/ride-detail/README.md), [Edit dashboard, route rides with two pages](screens/dashboard-edit-route/README.md)

### TS-109

**Edit dashboard is wider than the phone with 200 % text** · accessibility · this repository · **fixed**

- **Seen:** Missed by the audit. With 200 % text the page is 556 px wide in a window of 320 or 390 px, because the page buttons keep their words on one line.
- **Why it matters:** A person who needs large text has to scroll sideways to read and to reach the buttons.
- **Fix:** The words of the page buttons wrap, and the card is never wider than the window.
- **Code:** ui/src/lib/ride/dashboard/DashboardEditor.svelte
- **Resolution:** Built. The words of the page buttons wrap, and the page fits a window of 320 px with 200 % text.
- **Screens:** [Edit dashboard, static rides](screens/dashboard-edit/README.md) (phone-390-light), [Edit dashboard, route rides with two pages](screens/dashboard-edit-route/README.md) (phone-390-light)

### TS-111

**Settings is wider than the phone with 200 % text** · accessibility · this repository · **fixed**

- **Seen:** Missed by the audit. With 200 % text the page is 206 px wider than a window of 320 px, 166 px at 360 and 136 px at 390, because each spoken cue keeps its interval on the line of its name. "Set from maximum heart rate" runs over the edges of its button.
- **Why it matters:** A person who needs large text has to scroll sideways to read the page and to set an interval.
- **Fix:** The interval of a cue goes to a line of its own where it does not fit beside the name, and the words of the button wrap.
- **Code:** ui/src/lib/ride/CueInterval.svelte; ui/src/routes/(app)/settings/+page.svelte
- **Resolution:** Built as written. The page fits windows of 320, 360 and 390 px with 200 % text, with every cue turned on. At 100 % it looks as before.
- **Screens:** [Settings](screens/settings/README.md)

### TS-112

**With 200 % text, Account and the share sheet are too wide, and the map’s attribution lies on its zoom buttons** · accessibility · this repository · **fixed**

- **Seen:** Missed by the audit and found when every page was measured with 200 % text. At 320 px Account is 12 px wider than the window, and the sheet Share this ride scrolls 9 px sideways. The attribution of the map lies on the zoom buttons at 320 and 360 px, on a ride also at 390 px.
- **Why it matters:** A person who needs large text has to scroll sideways, and a tap on Zoom out can open the copyright page of the map.
- **Fix:** The words of Open Settings wrap, Revoke goes below the words of its link, and the map keeps room for its buttons and its attribution.
- **Code:** ui/src/lib/slots/PrivacySection.svelte; ui/src/lib/ride/ShareSheet.svelte; ui/src/lib/components/TrackMap.svelte
- **Resolution:** Built as written. The zoom buttons are 44 px at every text size, and the map is never lower than the buttons and three lines of attribution. At 100 % all of it looks as before.
- **Screens:** [Account](screens/account/README.md), [Ride, sharing: a live link](screens/ride-share-live/README.md), [A ride: route, map and charts](screens/ride-detail/README.md), [A shared ride, live with the map](screens/share/README.md)

### TS-114

**A shared ride without a signal still says "Now", and without JavaScript its times do not say their zone** · content · this repository · **fixed**

- **Seen:** Missed by the audit. Above the figures of a ride that is recording but silent the title is "Now", beside "No signal from the rider since 10:20". Without JavaScript the times of the page are UTC and do not say so, as History does.
- **Why it matters:** A follower takes figures from minutes ago for the present ones, or reads a time that is hours off.
- **Fix:** The title is "Last figures" whenever the figures are not from now. A time that the server writes says UTC.
- **Code:** ui/src/routes/share/+page.svelte
- **Resolution:** Built. The page says it once and not at each time, as the kit’s rule on dates wants (owner, 2026-12-24): "Times are in UTC", and only where it shows a time. With JavaScript the times are in the follower’s own zone, as before.
- **Screens:** [A shared ride, no signal from the rider](screens/share-silent/README.md)

### TS-120

**A clock that was set back takes a ride up with a negative ride time** · state · this repository · **fixed**

- **Seen:** Missed by the audit, found in a review. When the clock of the phone goes back by a few minutes, a page load goes on with the ride, whose last second is still to come. The ride time was then up to five minutes less than nothing.
- **Why it matters:** The rider reads a time that cannot be.
- **Fix:** The ride time never falls below that of the last second recorded. A ride goes on by itself while its last second lies less than five minutes from now, in either direction.
- **Code:** ui/src/lib/ride/go-on.ts; ui/src/lib/ride/recorder.ts
- **Resolution:** Built as written. A first repair asked after any clock that was set back, even by a few seconds; that is gone.
- **Screens:** [Ride, one left unfinished](screens/ride-recovered/README.md), [Ride: goes on by itself after a page load](screens/ride-went-on/README.md)

### TS-122

**Edit dashboard: with text at 200 % the labels run over the next tile** · accessibility · this repository · **fixed**

- **Seen:** At 320, 360 and 390 px “Distance, km” and “Cadence, rpm” run into the tile beside them. At 320 px the ride time is 9.9 px high, and the zone 5.4 px.
- **Why it matters:** A rider who needs large text cannot read what a tile is, or its figure.
- **Fix:** The label wraps inside its tile and the row grows with it. No figure is smaller than 12 px. The number of columns stays.
- **Code:** ui/src/lib/ride/dashboard/Tiles.svelte
- **Resolution:** Built as written. A word that is wider than its tile breaks, as on the ride screen.
- **Screens:** [Edit dashboard, static rides](screens/dashboard-edit/README.md), [Edit dashboard, route rides with two pages](screens/dashboard-edit-route/README.md)

### TS-123

**Finish after a page load says “Ride resumed”** · state · this repository · **fixed**

- **Seen:** Missed by the audit, found in a review. The cues begin with the first tap after a load, also when that tap is Finish.
- **Why it matters:** The rider hears the opposite of what was pressed.
- **Fix:** A Finish does not begin the cues; “Keep riding” does.
- **Code:** ui/src/lib/ride/session.ts
- **Resolution:** Built as written.
- **Screens:** [Ride: goes on by itself after a page load](screens/ride-went-on/README.md), [Ride: Finish asks](screens/ride-asking/README.md)

### TS-126

**A link that was only touched brings old data later** · state · this repository · **fixed**

- **Seen:** Missed by the audit, found in a review. The data of a page was fetched when a link to it was touched, and kept. History opened much later lacked a ride that another phone had sent since.
- **Why it matters:** The rider looks for a ride that is there.
- **Fix:** The code of a page is fetched early, its data only when it is opened.
- **Code:** ui/src/app.html
- **Resolution:** Built as written. A sheet is no longer opened with the data of its last opening either, such as Rename with the name before the change.
- **Screens:** [History](screens/history/README.md)

### TS-130

**While the clock of the phone is behind, the ride time stands still** · state · this repository · **fixed**

- **Seen:** Missed by the audit, found in a review. After the clock was set back and the page loaded again, 90 seconds of riding left the ride time at 0:00:22. It goes on once the clock has passed the last second recorded.
- **Why it matters:** The ride time, and every figure worked out from it, is too low for the rest of the ride.
- **Fix:** The ride goes on from its last second, whatever the clock says.
- **Code:** ui/src/lib/ride/recorder.ts
- **Resolution:** Built: a ride taken up again while the phone’s clock is behind its last second goes on from that second, and so does everything worked out from the time. Its end is counted the same way.
- **Screens:** [Ride: goes on by itself after a page load](screens/ride-went-on/README.md), [Ride, one left unfinished](screens/ride-recovered/README.md)

### TS-131

**A shared page without a track always says that it cannot be shown yet** · content · this repository · **fixed**

- **Seen:** “No part of the track can be shown yet: its start and its end are hidden.” also stands on the page of a finished ride that is shorter than the two distances, and on that of a ride without any fix.
- **Why it matters:** Whoever has the link waits for something that never comes, and reads that something is hidden where there is nothing.
- **Fix:** A complete ride has “No part of the track can be shown: its start and its end are hidden.”, and one without an accurate fix “This ride has no track.”
- **Code:** ui/src/routes/share/+page.svelte; ui/src/lib/server/shared.ts; api/internal/service/shares.go
- **Resolution:** Built as written (owner, 2026-12-25). Until every chunk is there the page says “yet”, as a line may still come. While there is nothing to draw from, because no accurate position has arrived, nothing is hidden, and the page says “No position yet. The track appears once the phone has one.”
- **Screens:** [A shared ride, finished](screens/share-finished/README.md), [A shared ride, live with the map](screens/share/README.md)

### TS-132

**In History the line of a ride runs on across a stretch that was not recorded** · state · this repository · **fixed**

- **Seen:** Found when docs/design.md was compared with the code. After a gap the line joins the last position before it to the first one after it, and nothing marks the stretch. The design says “marked”, and the track tile of the dashboard leaves such a stretch out.
- **Why it matters:** The rider sees a road that nobody rode, such as a straight line over a lake.
- **Fix:** The stretch is drawn differently, and the sentence under the track says what that means.
- **Code:** ui/src/routes/(app)/history/[id]/+page.server.ts; ui/src/lib/ride/track.ts
- **Resolution:** Built: the stretch is a dashed line, drawn and on the map, and the sentence under the track ends with "Dashed line: not recorded." The server marks the fix after such a stretch, however thin the track. A pause on the spot, with fixes at most 30 m apart, is no such stretch.
- **Screens:** [A ride: route, map and charts](screens/ride-detail/README.md)

### TS-135

**The time in each heart-rate zone is worked out and shown nowhere** · content · this repository · **fixed**

- **Seen:** Found when docs/design.md was compared with the code. The summary of every ride holds the seconds in each of the five zones, and no page shows them.
- **Why it matters:** A rider who trains by zones looks for this figure first.
- **Fix:** The page of a ride shows the time in each zone.
- **Code:** ui/src/lib/ride/history.ts
- **Resolution:** Built: the page of a ride with a heart rate has the card "Time in heart-rate zones", a table of the five zones, their bounds when the ride was recorded, and the time in each. A line says that the zones come from the settings at the time of the ride, with a link to them, and that seconds below zone 1 or without a heart rate are left out.
- **Screens:** [A ride: route, map and charts](screens/ride-detail/README.md), [A ride: on a trainer](screens/ride-detail-static/README.md)

### TS-136

**No link can be made while the ride is paused** · state · this repository · **fixed**

- **Seen:** Missed by the audit. In a pause the sheet says only “A link can be made while the ride is recording.”
- **Why it matters:** A rider stops to send the link, and is refused because of the stop.
- **Fix:** A link can be made in a pause too. Its page shows the pause at once.
- **Code:** ui/src/lib/ride/ShareSheet.svelte; ui/src/lib/ride/live.ts
- **Resolution:** Built as written (owner, 2026-12-25). A new link gets the figures of the moment at once, without waiting for the next turn of 5 s.
- **Screens:** [Ride, sharing while paused](screens/ride-share-err-paused/README.md)

### TS-137

**The zoom buttons of the map cover a part of the line** · layout · this repository · **fixed**

- **Seen:** Missed by the audit, found in a review. The map leaves 16 px at every side of the line, and its zoom buttons take 58 by 103 px of the top left corner. At 390 px they covered a part of about one line in eight, by an estimate with made-up rides.
- **Why it matters:** The rider, or a viewer of a shared ride, cannot see where that part of the ride went, and the start or the end may be hidden too.
- **Fix:** The line and its marks keep clear of the buttons.
- **Code:** ui/src/lib/components/TrackMap.svelte
- **Resolution:** Built. The line keeps clear of the buttons (owner, 2026-12-25). The room is taken only by a line that would run under them, which can cost one zoom step and so half its size; every other line is drawn as before. On a shared ride the room then stays while the page is open (call, 2026-12-25).
- **Screens:** [A ride: route, map and charts](screens/ride-detail/README.md), [A shared ride, live with the map](screens/share/README.md), [A shared ride, finished](screens/share-finished/README.md)

## Polish

### TS-39

**Figures stand out of line when one of them wraps** · visual · this repository · **fixed**

- **Seen:** At 390 px "142 avg, 158 max bpm" takes two lines, and "35.0 km/h" beside it moves down to the middle of the pair. At 360 px it happens in two rows.
- **Why it matters:** The eye runs along a row of numbers that is not a row.
- **Fix:** Align each pair to its top (content-start) and write the pair in two short lines on purpose: "142 bpm" and, muted, "158 max".
- **Code:** ui/src/routes/(app)/history/[id]/+page.svelte:70
- **Resolution:** Built as written.
- **Screens:** [A ride: route, map and charts](screens/ride-detail/README.md) (phone-360-light, phone-390-dark, phone-390-light, reflow-320-light), [A ride: the map tiles failed](screens/ride-detail-map-failed/README.md) (phone-360-light, phone-390-dark, phone-390-light)

### TS-40

**The age on the shared page counts seconds in lower case** · content · this repository · **fixed**

- **Seen:** "updated 1 seconds ago", "updated 79 seconds ago". It starts without a capital, unlike every other line of its kind.
- **Why it matters:** Small, on the only page that people outside the app see.
- **Fix:** "Updated just now" under ten seconds, then "Updated 40 seconds ago", then minutes.
- **Code:** ui/src/routes/share/+page.svelte:105
- **Resolution:** Built as written.
- **Screens:** [A shared ride, live with the map](screens/share/README.md), [A shared ride, figures only](screens/share-figures/README.md), [A shared ride, no signal from the rider](screens/share-silent/README.md), [A shared ride, finished](screens/share-finished/README.md), [A shared ride, the viewer’s own connection drops](screens/share-err-viewer-offline/README.md)

### TS-41

**"Finish the ride first." does not lead to the ride** · usability · this repository · **fixed**

- **Seen:** A refused ride that is still open says so in its card, with no link.
- **Why it matters:** The person has to find the ride screen in the menu.
- **Fix:** Make it a link to /ride: "Finish this ride first".
- **Code:** ui/src/routes/(offline)/rides/+page.svelte:210-211
- **Resolution:** Built as written.
- **Screens:** [On this phone, a refused ride still being recorded](screens/rides-err-open/README.md)

### TS-42

**Apostrophes are straight** · content · this repository · **fixed**

- **Seen:** Every sentence of the app that has one uses the typewriter mark: "The map couldn't load.", "The ride can't be shown right now", "sofia.marin's ride".
- **Why it matters:** DESIGN 9.6 asks for typographic apostrophes in prose.
- **Fix:** Replace them in the copy, together with the kit’s fixed sentences, and add a lint for them.
- **Code:** ui/src/routes/share/+page.svelte:86; ui/src/routes/share/+error.svelte; ui/src/lib/components/TrackMap.svelte:99; ui/src/lib/ride/ShareSheet.svelte
- **Resolution:** The app’s own sentences have typographic apostrophes, the page shown when the app cannot start included, and a test keeps them. The kit’s sentences have them since tenant kit 1.9.0.
- **Screens:** [A shared ride, live with the map](screens/share/README.md), [A shared ride while the API is unreachable](screens/share-err-unreachable/README.md), [A ride: the map tiles failed](screens/ride-detail-map-failed/README.md)

### TS-66

**Toasts differ in their full stop, their height and what they name** · consistency · kit · **fixed**

- **Seen:** "jordan disabled." and "Single sign-on unlinked for robin." end with a full stop; "Single sign-on changed for robin", "User added" and "Password reset for riley" do not. "User added" does not name the user. The toast with Undo is taller than the others.
- **Why it matters:** Seen one after the other, they look like the work of different apps.
- **Fix:** A toast of one phrase has no full stop; the fixed failure sentences keep theirs. One minimum height, 48 px. One toast at a time: the package exports a toast that clears the one before, which the kit's own code does by hand and two tenants forget.
- **Code:** ui/packages/tenant-kit-ui/src/lib/screens/UsersScreen.svelte; ui/packages/tenant-kit-ui/src/lib/components/toaster/toaster.svelte
- **Same cause as:** KIT-40
- **Resolution:** Came with tenant kit 1.7.0, whose own tests for it run in this app.
- **Screens:** [Toast: user disabled, with Undo](screens/admin-users-toast-disabled/README.md), [Toast: after Undo](screens/admin-users-toast-undone/README.md), [Toast: user added (answer simulated)](screens/admin-users-toast-added/README.md), [Toast: single sign-on unlinked (answer simulated)](screens/admin-users-toast-unlinked/README.md), [Toast: password reset (answer simulated)](screens/admin-users-toast-password/README.md), [Toast: single sign-on changed (answer simulated)](screens/admin-users-toast-relinked/README.md)

### TS-73

**"Page 1 of 2" breaks over two lines between its buttons** · layout · this repository · **fixed**

- **Seen:** At 360 px the words are 69 px wide and take two lines, at 320 px three. At 390 px they fit on one.
- **Why it matters:** The row jumps in height, and the number stands alone under the word.
- **Fix:** "1 of 2", which never wraps, between two icon buttons named Previous page and Next page. It comes with the paging of TS-02.
- **Code:** ui/src/lib/ride/dashboard/Dashboard.svelte:68-74
- **Resolution:** Built, with "with example figures" beside the number of tiles. Turning pages waits for TS-02.
- **Screens:** [Ride, recording a route: page 1](screens/ride-route/README.md) (phone-360-light), [Ride, recording a route with no sensor and location refused](screens/ride-missing/README.md) (phone-360-light)

### TS-74

**The shared page says "Try again in a moment." and has no button for it** · state · this repository · **fixed**

- **Seen:** When the server cannot be reached, a share link opens on a title and that sentence. The page does not try again by itself.
- **Why it matters:** A follower has to know that the browser can reload. The kit gives the same case a Try again (KIT-03).
- **Fix:** A Try again button that loads the page. "This link has ended" gets none, since trying again does not help there.
- **Code:** ui/src/routes/share/+error.svelte:17
- **Same cause as:** KIT-03
- **Resolution:** Built. Try again is a link that looks like a button, so that it works without JavaScript.
- **Screens:** [A shared ride while the API is unreachable](screens/share-err-unreachable/README.md)

### TS-91

**Nothing says what a role allows where it is given** · content · kit · **fixed**

- **Seen:** The Roles sheet and Add user offer "admin" and "rider" without a word about them, and the Roles page lists only codes such as "ride:write".
- **Why it matters:** The person grants access from memory.
- **Fix:** A role gets a description of one line in api/acl/roles.yaml, an additive field on tenantkit.identity.v1.Role, and it is shown under the name in the Roles sheet, in Add user and on the Roles page.
- **Code:** go/acl/roles.go; proto/tenantkit/identity/v1/admin.proto; ui/packages/tenant-kit-ui/src/lib/screens/UsersScreen.svelte
- **Same cause as:** KIT-32
- **Resolution:** Built with tenant kit 1.9.0, with the app’s own line for each role: "Records and shares their own rides, and sees nobody else’s" and "Manages people and sees nobody’s rides".
- **Screens:** [Roles sheet of a user](screens/admin-users-roles/README.md), [Role removal refused: the last administrator](screens/admin-users-err-roles/README.md), [Roles](screens/admin-roles/README.md), [Add user sheet](screens/admin-users-add/README.md), [Add user, as a page (no-JS route)](screens/admin-users-add-page/README.md)

### TS-100

**From 768 px a toast is centred on the window, not on the page** · layout · kit · **fixed**

- **Seen:** At 768 px the toast runs from 206 to 562 px and lies across the border of the side navigation at 225 px. At 1280 px it runs from 462 to 818 px, and the middle of the page is at 752 px.
- **Why it matters:** It looks misplaced, and on a tablet it covers the navigation.
- **Fix:** From 768 px the toaster is moved by half the width of the side navigation, to the middle of the main column. svelte-sonner fixes `left: 50%` above 600 px and ignores the offset there, so the shell sets it in CSS on the container. While a sheet or a dialog is open, with `bare` (KIT-58) and on a phone it stays in the middle of the window, where the sheet is. COMPONENTS 8 says so.
- **Code:** ui/packages/tenant-kit-ui/src/lib/components/toaster; app-shell/app-shell.svelte; ui/design-system/COMPONENTS.md 8
- **Same cause as:** KIT-62
- **Resolution:** Came with tenant kit 1.7.0, whose own tests for it run in this app.
- **Screens:** [Toast: user disabled, with Undo](screens/admin-users-toast-disabled/README.md) (desktop-1280-light, tablet-768-light), [Toast: after Undo](screens/admin-users-toast-undone/README.md) (desktop-1280-light, tablet-768-light), [Toast: user added (answer simulated)](screens/admin-users-toast-added/README.md) (desktop-1280-light, tablet-768-light), [Toast: single sign-on unlinked (answer simulated)](screens/admin-users-toast-unlinked/README.md) (desktop-1280-light, tablet-768-light), [Toast: single sign-on changed (answer simulated)](screens/admin-users-toast-relinked/README.md) (desktop-1280-light, tablet-768-light), [Toast: password reset (answer simulated)](screens/admin-users-toast-password/README.md) (desktop-1280-light, tablet-768-light)

### TS-108

**Sharing privacy explains itself in a developer’s words** · content · this repository · **fixed**

- **Seen:** Missed by the audit. "The distances are read when the page is drawn, so tightening them applies to links already out. The expiry is fixed when a link is minted."
- **Why it matters:** A rider must work out whether a link that is already sent becomes safer.
- **Fix:** Say which change counts for links that are already sent, and which only for new ones.
- **Code:** ui/src/lib/account-sections.ts
- **Resolution:** Built: "A change of the two distances also counts for links you already sent. A change of the hours counts only for new links." Both were checked in the API.
- **Screens:** [Account](screens/account/README.md)

### TS-113

**The tyre in the wheel size sheet is cut with 200 % text** · accessibility · this repository · **fixed**

- **Seen:** Missed by the audit. With 200 % text "700×25C, 2105 mm" is up to 131 px longer than its field, which keeps it on one line and cuts it.
- **Why it matters:** The millimetres, which the rider is asked to check, are not to be read there.
- **Fix:** The words of the chosen tyre wrap, and the field grows when it needs more lines.
- **Code:** ui/src/lib/ride/WheelQuestion.svelte
- **Resolution:** Built as written, and tried in Chromium. At 100 % the field looks as before.
- **Screens:** [Ride: another wheel size](screens/ride-wheel-change/README.md)

### TS-115

**Two accessibility tests of the ride screens need two thirds of their time** · state · this repository · **fixed**

- **Seen:** Missed by the audit; no person sees it. Each of the two tests of Ride and On this phone, light and dark, went through three widths in 20 to 22 of its 30 seconds. The test of the wheel question took 16 seconds.
- **Why it matters:** On a slower machine they fail although nothing is wrong.
- **Fix:** One test for each width and theme, with the same screens, and one for each part of the wheel question.
- **Code:** ui/e2e/ride-offline.spec.ts
- **Resolution:** Built as written. Each takes between 1 and 8 of its 30 seconds, and the time limit is unchanged.
- **Screens:** [Ride, before the start](screens/ride-ready/README.md), [Ride, recording on a trainer: first screen](screens/ride-static/README.md), [Ride, just finished](screens/ride-finished/README.md), [On this phone](screens/rides/README.md)

### TS-125

**Without JavaScript a date without a clock has UTC after it** · content · this repository · **fixed**

- **Seen:** Missed by the audit, found in a review. History shows “22 Nov 2025 UTC”.
- **Why it matters:** UTC says something about a clock, and there is none.
- **Fix:** Only a time says that it is UTC.
- **Code:** ui/src/lib/ride/when.ts
- **Resolution:** Built otherwise: no time has UTC after it any more. One line on the page says "Times are in UTC", as the kit’s rule on dates wants (owner, 2026-12-24).
- **Screens:** [History](screens/history/README.md), [History, older rides](screens/history-older/README.md), [A ride: route, map and charts](screens/ride-detail/README.md)

### TS-133

**The line of a shared ride has no mark at its start** · visual · this repository · **fixed**

- **Seen:** Found when docs/design.md was compared with the code. The design gives every track a start mark and an end mark. A shared ride has only the square at its end.
- **Why it matters:** Whoever has the link cannot see in which direction the ride goes.
- **Fix:** A mark where the line begins, which does not say that the ride began there.
- **Code:** ui/src/lib/components/TrackLine.svelte; ui/src/lib/components/TrackMap.svelte
- **Resolution:** Built: a circle where the visible line begins, drawn and on the map. The sentence calls it "the first point shown", which does not say that the ride began there. It stands on the first point of the line that the page has anyway, so it tells nothing new about the hidden start: tried with 1000 made-up rides from 40 places, whoever looks for the hidden place from the marks alone gets as far as from the line without them, to the middle of the hidden square.
- **Screens:** [A shared ride, live with the map](screens/share/README.md), [A shared ride, finished](screens/share-finished/README.md)

### TS-134

**The ascent does not say that it is approximate** · content · this repository · **fixed**

- **Seen:** Found when docs/design.md was compared with the code. The ascent comes from the altitude of the GPS, smoothed. The design labels it “approximate”; History and the dashboard show the bare figure.
- **Why it matters:** The rider takes it to be as exact as the distance.
- **Fix:** The label says that the figure is approximate.
- **Code:** ui/src/lib/ride/history.ts; ui/src/lib/ride/dashboard/tiles.ts
- **Resolution:** Built: "Approx. ascent" among the figures of a ride, on a tile of the dashboard and in its editor.
- **Screens:** [A ride: route, map and charts](screens/ride-detail/README.md)

## Screens

| Screen | Route | Screenshots | critical | major | minor | polish |
|---|---|---|---|---|---|---|
| [Sign in](screens/login/README.md) | `/login` | 7 | 0 | 0 | 1 | 0 |
| [Sign in, wrong password](screens/login-refused/README.md) | `/login` | 7 | 0 | 0 | 2 | 0 |
| [Unknown page, signed in](screens/not-found/README.md) | `/no-such-page` | 7 | 0 | 1 | 0 | 0 |
| [Account](screens/account/README.md) | `/account` | 7 | 0 | 4 | 6 | 1 |
| [More sheet](screens/more-sheet/README.md) | `/` | 3 | 0 | 2 | 2 | 0 |
| [Change theme sheet](screens/theme-sheet/README.md) | `/` | 8 | 0 | 0 | 2 | 0 |
| [Users](screens/admin-users/README.md) | `/admin/users` | 7 | 1 | 2 | 6 | 0 |
| [Add user sheet](screens/admin-users-add/README.md) | `/admin/users/new` | 7 | 0 | 1 | 2 | 1 |
| [Add user, as a page (no-JS route)](screens/admin-users-add-page/README.md) | `/admin/users/new` | 7 | 0 | 1 | 2 | 1 |
| [Add user sheet, refused](screens/admin-users-add-refused/README.md) | `/admin/users/new` | 7 | 0 | 0 | 5 | 0 |
| [Roles sheet of a user](screens/admin-users-roles/README.md) | `/admin/users` | 7 | 0 | 0 | 1 | 1 |
| [Reset password sheet](screens/admin-users-password/README.md) | `/admin/users` | 7 | 0 | 1 | 3 | 0 |
| [Change single sign-on sheet](screens/admin-users-relink/README.md) | `/admin/users` | 8 | 0 | 3 | 2 | 0 |
| [Unlink single sign-on dialog](screens/admin-users-unlink/README.md) | `/admin/users` | 8 | 0 | 1 | 1 | 0 |
| [Roles](screens/admin-roles/README.md) | `/admin/roles` | 7 | 0 | 2 | 2 | 1 |
| [Home](screens/home/README.md) | `/` | 7 | 0 | 3 | 1 | 0 |
| [Home, administrator](screens/home-admin/README.md) | `/` | 7 | 0 | 2 | 1 | 0 |
| [More sheet, administrator](screens/more-sheet-admin/README.md) | `/` | 3 | 0 | 2 | 2 | 0 |
| [History, administrator (may not read rides)](screens/forbidden/README.md) | `/history` | 7 | 0 | 2 | 0 | 0 |
| [Ride, administrator](screens/ride-admin/README.md) | `/ride` | 7 | 0 | 1 | 1 | 0 |
| [Ride, before the start](screens/ride-ready/README.md) | `/ride` | 8 | 0 | 5 | 3 | 1 |
| [Ride, before the start, sensors connected](screens/ride-ready-sensors/README.md) | `/ride` | 8 | 0 | 0 | 1 | 0 |
| [Ride, a new rider (no wheel size)](screens/ride-ready-new/README.md) | `/ride` | 8 | 0 | 1 | 2 | 0 |
| [Ride: the wheel size, asked for once](screens/ride-wheel/README.md) | `/ride` | 4 | 0 | 1 | 0 | 0 |
| [Ride: another wheel size](screens/ride-wheel-change/README.md) | `/ride` | 4 | 0 | 0 | 0 | 1 |
| [Ride: a route ride begun with no confirmed wheel size](screens/ride-gps-only-on/README.md) | `/ride` | 4 | 0 | 0 | 0 | 0 |
| [Ride, no JavaScript](screens/ride-nojs/README.md) | `/ride` | 7 | 0 | 0 | 1 | 0 |
| [Ride, recording on a trainer: first screen](screens/ride-static/README.md) | `/ride` | 9 | 0 | 5 | 2 | 1 |
| [Ride, recording on a trainer: scrolled to the end](screens/ride-static-end/README.md) | `/ride` | 8 | 0 | 3 | 1 | 0 |
| [Ride, recording on a trainer: whole page](screens/ride-static-full/README.md) | `/ride` | 7 | 0 | 3 | 1 | 0 |
| [Ride, recording a route: page 1](screens/ride-route/README.md) | `/ride` | 8 | 0 | 4 | 1 | 1 |
| [Ride, recording a route: page 2, the track](screens/ride-route-track/README.md) | `/ride` | 8 | 0 | 4 | 1 | 0 |
| [Ride, paused](screens/ride-paused/README.md) | `/ride` | 8 | 0 | 5 | 0 | 0 |
| [Ride, recording a route with no sensor and location refused](screens/ride-missing/README.md) | `/ride` | 8 | 0 | 4 | 0 | 1 |
| [Ride, recording with no connection](screens/ride-offline/README.md) | `/ride` | 8 | 0 | 3 | 0 | 0 |
| [Ride, sharing: what the link shows](screens/ride-share/README.md) | `/ride` | 8 | 0 | 3 | 1 | 0 |
| [Ride, sharing: the link, shown once](screens/ride-share-link/README.md) | `/ride` | 8 | 0 | 2 | 1 | 0 |
| [Ride, sharing: a live link](screens/ride-share-live/README.md) | `/ride` | 7 | 0 | 2 | 2 | 0 |
| [Ride, just finished](screens/ride-finished/README.md) | `/ride` | 8 | 0 | 0 | 2 | 1 |
| [Ride, one left unfinished](screens/ride-recovered/README.md) | `/ride` | 8 | 1 | 1 | 4 | 0 |
| [Ride: goes on by itself after a page load](screens/ride-went-on/README.md) | `/ride` | 4 | 0 | 0 | 3 | 0 |
| [Edit dashboard, static rides](screens/dashboard-edit/README.md) | `/dashboard/edit?kind=static` | 8 | 0 | 2 | 4 | 0 |
| [Edit dashboard, route rides with two pages](screens/dashboard-edit-route/README.md) | `/dashboard/edit?kind=route` | 8 | 0 | 0 | 5 | 0 |
| [Edit dashboard, just saved](screens/dashboard-edit-saved/README.md) | `/dashboard/edit?kind=static` | 8 | 0 | 1 | 0 | 0 |
| [On this phone](screens/rides/README.md) | `/rides` | 8 | 0 | 6 | 3 | 1 |
| [On this phone, a new rider](screens/rides-empty/README.md) | `/rides` | 7 | 0 | 0 | 1 | 0 |
| [On this phone, a ride the server refused](screens/rides-refused/README.md) | `/rides` | 8 | 0 | 2 | 3 | 0 |
| [On this phone, delete dialog](screens/rides-delete/README.md) | `/rides` | 7 | 0 | 1 | 1 | 0 |
| [Sync sheet, nothing waiting](screens/sync/README.md) | `/offline/sync` | 7 | 0 | 0 | 2 | 0 |
| [Sync sheet, a refused ride](screens/sync-refused/README.md) | `/offline/sync` | 8 | 0 | 0 | 4 | 0 |
| [You are offline](screens/offline-page/README.md) | `/history` | 7 | 0 | 0 | 2 | 0 |
| [History](screens/history/README.md) | `/history` | 8 | 0 | 5 | 7 | 1 |
| [History, older rides](screens/history-older/README.md) | `/history?after=…` | 7 | 0 | 1 | 4 | 1 |
| [History, a new rider](screens/history-empty/README.md) | `/history` | 7 | 0 | 0 | 3 | 0 |
| [A ride: route, map and charts](screens/ride-detail/README.md) | `/history/[id]` | 8 | 1 | 1 | 9 | 3 |
| [A ride: 163 km and a 90-character name](screens/ride-detail-long/README.md) | `/history/[id]` | 7 | 1 | 0 | 2 | 0 |
| [A ride, imperial units](screens/ride-detail-imperial/README.md) | `/history/[id]` | 7 | 1 | 0 | 1 | 0 |
| [A ride: on a trainer](screens/ride-detail-static/README.md) | `/history/[id]` | 7 | 0 | 0 | 3 | 0 |
| [A ride: the map tiles failed](screens/ride-detail-map-failed/README.md) | `/history/[id]` | 7 | 0 | 0 | 1 | 2 |
| [A ride: not finished](screens/ride-detail-open/README.md) | `/history/[id]` | 7 | 1 | 0 | 1 | 0 |
| [A ride: chart data open](screens/ride-detail-data/README.md) | `/history/[id]` | 7 | 0 | 0 | 0 | 0 |
| [A ride: rename refused](screens/ride-detail-rename-refused/README.md) | `/history/[id]` | 7 | 0 | 0 | 1 | 0 |
| [A ride: renamed](screens/ride-detail-renamed/README.md) | `/history/[id]` | 7 | 0 | 0 | 2 | 0 |
| [A ride: delete dialog](screens/ride-detail-delete/README.md) | `/history/[id]` | 7 | 0 | 0 | 2 | 0 |
| [A ride that does not exist](screens/ride-detail-missing/README.md) | `/history/[id]` | 7 | 0 | 1 | 0 | 0 |
| [Settings](screens/settings/README.md) | `/settings` | 9 | 0 | 6 | 5 | 0 |
| [Settings, a section saved](screens/settings-saved/README.md) | `/settings` | 7 | 0 | 1 | 0 | 0 |
| [Settings, values refused](screens/settings-refused/README.md) | `/settings` | 7 | 0 | 2 | 3 | 0 |
| [Account, sharing privacy refused](screens/account-privacy-refused/README.md) | `/settings, before: /account` | 7 | 0 | 1 | 3 | 0 |
| [A shared ride, live with the map](screens/share/README.md) | `/share` | 7 | 1 | 6 | 3 | 3 |
| [A shared ride, figures only](screens/share-figures/README.md) | `/share` | 7 | 0 | 0 | 0 | 1 |
| [A shared ride, before its first figures](screens/share-waiting/README.md) | `/share` | 7 | 0 | 1 | 0 | 0 |
| [A shared ride, no signal from the rider](screens/share-silent/README.md) | `/share` | 7 | 1 | 1 | 1 | 1 |
| [A shared ride, finished](screens/share-finished/README.md) | `/share` | 7 | 1 | 3 | 3 | 2 |
| [A shared ride whose link has ended](screens/share-ended/README.md) | `/share` | 7 | 0 | 0 | 0 | 0 |
| [Sign in, the app cannot be reached](screens/login-err-unreachable/README.md) | `/login` | 6 | 0 | 0 | 3 | 0 |
| [Sign in, single sign-on needs linking first](screens/login-err-sso/README.md) | `/login` | 6 | 0 | 0 | 1 | 0 |
| [Sign in, too many attempts](screens/login-err-rate/README.md) | `/login` | 6 | 0 | 0 | 3 | 0 |
| [Change password, wrong current password](screens/account-err-current/README.md) | `/account` | 6 | 0 | 0 | 2 | 0 |
| [Change password, the two do not match](screens/account-err-mismatch/README.md) | `/account` | 6 | 0 | 0 | 2 | 0 |
| [Change password, saved (answer simulated)](screens/account-saved/README.md) | `/account` | 6 | 0 | 0 | 2 | 0 |
| [Account, linking single sign-on refused](screens/account-err-sso/README.md) | `/account` | 6 | 0 | 0 | 0 | 0 |
| [Account, single sign-on linked](screens/account-sso-linked/README.md) | `/account` | 6 | 0 | 0 | 1 | 0 |
| [Toast: user disabled, with Undo](screens/admin-users-toast-disabled/README.md) | `/admin/users` | 6 | 1 | 0 | 4 | 2 |
| [Toast: after Undo](screens/admin-users-toast-undone/README.md) | `/admin/users` | 6 | 1 | 0 | 3 | 2 |
| [Toast: user added (answer simulated)](screens/admin-users-toast-added/README.md) | `/admin/users` | 6 | 2 | 0 | 3 | 2 |
| [Toast: single sign-on unlinked (answer simulated)](screens/admin-users-toast-unlinked/README.md) | `/admin/users` | 6 | 1 | 0 | 3 | 2 |
| [Disable refused: the last administrator](screens/admin-users-err-lockout/README.md) | `/admin/users` | 6 | 2 | 0 | 3 | 0 |
| [Role removal refused: the last administrator](screens/admin-users-err-roles/README.md) | `/admin/users` | 6 | 0 | 0 | 1 | 1 |
| [Disable, the app cannot be reached](screens/admin-users-err-unreachable/README.md) | `/admin/users` | 6 | 2 | 0 | 3 | 0 |
| [Add user sheet, the username is taken](screens/admin-users-add-err-taken/README.md) | `/admin/users/new` | 6 | 0 | 1 | 3 | 0 |
| [Add user sheet, the passwords differ](screens/admin-users-add-err-mismatch/README.md) | `/admin/users/new` | 6 | 0 | 0 | 3 | 0 |
| [Add user sheet, the server fails (simulated)](screens/admin-users-add-err-failed/README.md) | `/admin/users/new` | 7 | 0 | 1 | 2 | 0 |
| [Add user page, the server fails: a toast (simulated)](screens/admin-users-add-page-err-failed/README.md) | `/admin/users/new` | 6 | 0 | 0 | 1 | 0 |
| [Reset password sheet, too short](screens/admin-users-password-err/README.md) | `/admin/users` | 6 | 0 | 0 | 5 | 0 |
| [Toast: password reset (answer simulated)](screens/admin-users-toast-password/README.md) | `/admin/users` | 6 | 1 | 0 | 3 | 2 |
| [Change single sign-on sheet, refused](screens/admin-users-relink-err/README.md) | `/admin/users` | 6 | 0 | 1 | 3 | 0 |
| [Toast: single sign-on changed (answer simulated)](screens/admin-users-toast-relinked/README.md) | `/admin/users` | 6 | 1 | 0 | 3 | 2 |
| [Settings, a card saved during a ride: the recording has stopped](screens/settings-err-ride/README.md) | `/settings` | 6 | 1 | 1 | 0 | 0 |
| [Account, sharing privacy saved during a ride: the recording has stopped](screens/account-err-ride/README.md) | `/settings, before: /account` | 6 | 1 | 0 | 1 | 0 |
| [Sync sheet during a ride, an update is ready](screens/sync-update-ready/README.md) | `/offline/sync` | 6 | 0 | 1 | 2 | 0 |
| [Sync sheet, after Update ready was pressed during a ride: the recording has stopped](screens/sync-err-ride/README.md) | `/offline/sync` | 6 | 1 | 1 | 2 | 0 |
| [Sign out during a ride, with nothing waiting to be sent: what the rider sees](screens/sign-out-err-ride/README.md) | `/login` | 6 | 1 | 0 | 1 | 0 |
| [Ride, paused by hand, ten minutes later with the sensors still sending](screens/ride-paused-moving/README.md) | `/ride` | 7 | 0 | 4 | 0 | 0 |
| [Ride, opened in a second tab while the first one records](screens/ride-err-second-tab/README.md) | `/ride` | 6 | 1 | 0 | 0 | 0 |
| [Ride, History tapped with no connection during a recording](screens/ride-err-offline-nav/README.md) | `/history` | 6 | 0 | 1 | 0 | 0 |
| [A shared ride whose rider stopped at a light: the app paused by itself](screens/share-err-paused/README.md) | `/share` | 6 | 0 | 1 | 0 | 0 |
| [A shared ride: paused, and then nothing more from the phone](screens/share-paused-silent/README.md) | `/share` | 4 | 0 | 1 | 0 | 0 |
| [Settings, Save tapped twice while the answer is held back](screens/settings-err-twice/README.md) | `/settings` | 6 | 0 | 0 | 1 | 0 |
| [A ride: Delete tapped twice while the answer is held back](screens/ride-detail-err-delete-twice/README.md) | `/history/[id]` | 6 | 0 | 1 | 1 | 0 |
| [Sign in, both fields blank](screens/login-err-blank/README.md) | `/login` | 6 | 0 | 0 | 2 | 0 |
| [History while the API is unreachable](screens/history-err-unreachable/README.md) | `/history` | 6 | 0 | 1 | 0 | 0 |
| [A shared ride while the API is unreachable](screens/share-err-unreachable/README.md) | `/share` | 6 | 0 | 0 | 0 | 2 |
| [A shared ride, the viewer’s own connection drops](screens/share-err-viewer-offline/README.md) | `/share` | 6 | 1 | 1 | 0 | 1 |
| [Settings, wheel size out of range](screens/settings-err-wheel/README.md) | `/settings` | 6 | 0 | 2 | 2 | 0 |
| [Settings, cues refused](screens/settings-err-cues/README.md) | `/settings` | 6 | 0 | 2 | 3 | 0 |
| [Settings, changed on another device first](screens/settings-err-stale/README.md) | `/settings` | 6 | 0 | 1 | 0 | 0 |
| [Settings, Save while the API is unreachable](screens/settings-err-submit/README.md) | `/settings` | 6 | 0 | 2 | 0 | 0 |
| [Account, sharing privacy saved](screens/account-privacy-saved/README.md) | `/settings, before: /account` | 6 | 0 | 0 | 1 | 0 |
| [Account, sharing privacy changed on another device first](screens/account-privacy-err-stale/README.md) | `/settings, before: /account` | 6 | 0 | 0 | 1 | 0 |
| [A ride: a name over 100 characters](screens/ride-detail-rename-err-long/README.md) | `/history/[id]` | 6 | 0 | 0 | 0 | 0 |
| [A ride: Rename while the API is unreachable](screens/ride-detail-rename-err-submit/README.md) | `/history/[id]` | 6 | 0 | 2 | 0 | 0 |
| [A ride: Delete while the API is unreachable](screens/ride-detail-delete-err-submit/README.md) | `/history/[id]` | 6 | 0 | 2 | 0 | 0 |
| [History, just after a ride is deleted](screens/history-deleted/README.md) | `/history` | 6 | 0 | 1 | 3 | 0 |
| [Ride, recording on a trainer with no sensor](screens/ride-static-bare/README.md) | `/ride` | 7 | 0 | 4 | 0 | 0 |
| [Ride, Start while the phone’s storage refuses writes](screens/ride-err-start/README.md) | `/ride` | 6 | 0 | 1 | 1 | 0 |
| [Ride, the phone’s storage fails during a recording](screens/ride-err-store-lost/README.md) | `/ride` | 6 | 0 | 1 | 2 | 0 |
| [Ride, the browser gives the app no storage](screens/ride-err-storage/README.md) | `/ride` | 7 | 0 | 0 | 1 | 0 |
| [Ride, the session ends within four hours](screens/ride-err-session-short/README.md) | `/ride` | 7 | 0 | 1 | 0 | 0 |
| [Ride, the session ended during a recording](screens/ride-err-sign-in/README.md) | `/ride` | 6 | 0 | 2 | 1 | 0 |
| [Edit dashboard, settings changed on another device](screens/dashboard-edit-err-replaced/README.md) | `/dashboard/edit` | 6 | 0 | 1 | 1 | 0 |
| [Edit dashboard, Save refused by the phone’s storage: what the person sees](screens/dashboard-edit-err-storage/README.md) | `/dashboard/edit` | 6 | 0 | 2 | 0 | 0 |
| [Ride, a share link refused by the server](screens/ride-share-err-refused/README.md) | `/ride` | 6 | 0 | 0 | 1 | 0 |
| [Ride, a share link that got no answer](screens/ride-share-err-failed/README.md) | `/ride` | 6 | 0 | 2 | 0 | 0 |
| [Ride, five live links](screens/ride-share-err-limit/README.md) | `/ride` | 6 | 0 | 1 | 1 | 0 |
| [Ride, sharing while paused](screens/ride-share-err-paused/README.md) | `/ride` | 6 | 0 | 0 | 1 | 0 |
| [Ride, the link just copied](screens/ride-share-copied/README.md) | `/ride` | 6 | 0 | 0 | 1 | 0 |
| [Ride, a link revoked with no connection](screens/ride-share-err-revoke-offline/README.md) | `/ride` | 6 | 0 | 0 | 0 | 0 |
| [On this phone, a ride waiting for a connection](screens/rides-err-offline/README.md) | `/rides` | 6 | 0 | 0 | 0 | 0 |
| [On this phone, a ride the server keeps failing on](screens/rides-err-stuck/README.md) | `/rides` | 6 | 0 | 1 | 2 | 0 |
| [On this phone, a refused ride still being recorded](screens/rides-err-open/README.md) | `/rides` | 6 | 0 | 0 | 3 | 1 |
| [Sync sheet, changes waiting for a connection](screens/sync-err-offline/README.md) | `/offline/sync` | 6 | 0 | 0 | 3 | 0 |
| [Sync sheet, a change the server keeps failing on](screens/sync-err-stuck/README.md) | `/offline/sync` | 6 | 0 | 0 | 3 | 0 |
| [Sync, the session ended with changes waiting](screens/sync-err-sign-in/README.md) | `/ride` | 6 | 0 | 0 | 1 | 0 |
| [Sign out with unsent changes](screens/sign-out-err-unsent/README.md) | `/ride` | 6 | 1 | 1 | 0 | 0 |
| [Sign out with unsent changes, once the More sheet is closed](screens/sign-out-err-dialog/README.md) | `/ride` | 4 | 0 | 1 | 0 | 0 |
| [Offline with no one signed in on this device](screens/offline-err-signed-out/README.md) | `/ride` | 6 | 0 | 0 | 1 | 0 |
| [Ride, the app was updated in another tab](screens/ride-err-updated/README.md) | `/ride` | 6 | 0 | 1 | 0 | 0 |
| [Ride: the menu of a ride](screens/ride-menu/README.md) | `/ride` | 3 | 0 | 0 | 0 | 0 |
| [Ride: Finish asks](screens/ride-asking/README.md) | `/ride` | 6 | 0 | 0 | 1 | 0 |
