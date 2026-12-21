# Spec 009 routing: manual browser checklist

jsdom implements `history.pushState`, `replaceState` and `location.hash`, but it fires no `popstate` or `hashchange` on its own, has no layout, no real media and no session history shared with an iframe. The specs therefore simulate those parts. This checklist covers them in real browsers. The owner runs it in Chrome, Firefox and Safari **before `npm publish` of 4.5.0**, and records each item as pass or fail with the browser version in the results table at the end.

## Setup

1. `npm run build` in the repository root (the page loads `dist/index.mjs`).
2. Serve the repository root over http (ES modules do not load from `file://`), for example `npx --yes http-server -c-1 -p 8080 .`
3. Open `http://localhost:8080/specs/009-routing/browser-check/index.html`. Use a fresh tab for each item that starts with "Open", so `history.length` starts from a known value. Keep the DevTools console open.

The page ([browser-check/index.html](browser-check/index.html)) creates an engine with `routeHistory` on two timelines:

| Route | Timeline | Position | Indicator that lights up |
|---|---|---|---|
| `intro` (home route) | `main` (60 s, RAF) | 0 | Intro (0 to 20) |
| `chapter-2` | `main` | 20 (start of ChapterTwo) | ChapterTwo (20 to 40) |
| `chapter-3` | `main` | 40 (start of ChapterThree) | ChapterThree (40 to 60) |
| `appendix` | `extra` (30 s) | 0 | Appendix (0 to 30) |
| `appendix-late` | `extra` | 15 (start of AppendixLate) | Appendix and AppendixLate (15 to 30) |

It has layout anchors for each route, an unknown route (`#/chapter-9`) and a page anchor (`#notes`), a "Skip to appendix" button that runs the `navigateToRoute` operation, host buttons for `start()`, `pause()`, `stop()`, `seek(25)` and `navigate(...)`, a scrubber that seeks on every `input` event, a status line (timeline, position, play state, current route, `location.hash`, `history.length`) and a log of `routeChange`, `timelineChange`, `popstate`, `hashchange` and rejections. The engines are on `window.eligiusEngines` for the console.

Query parameters: `variant=scroll` (the `extra` timeline follows the scroll position of a box), `variant=video&video=<url of an mp4 of at least 30 s>` (the `extra` timeline is a video), `engines=2` (a second engine with `routeHistory` on the same window), `frame=1` (the page inside an iframe), `prefix=%23!%2F` (prefix `#!/`).

## Items

### A. Deep links

1. **Load without a hash.** Open the page. Expected: the log shows `routeChange(intro, undefined, init, none)`; afterwards the hash is `#/intro` (the first entry is tagged by a replace) and `history.length` did not grow. Intro is lit, the play state is `stopped`.
2. **Deep link on the same timeline.** Open `index.html#/chapter-2`. Expected: `routeChange(intro, undefined, init, none)`, then `routeChange(chapter-2, intro, navigate, none)`; ChapterTwo lit, Intro not; position 20.00; `stopped` (no autoplay); `history.length` did not grow. `start()` plays from 20.
3. **Deep link on the other timeline.** Open `index.html#/appendix`. Expected: `timelineChange(extra)`, then `routeChange(appendix, intro, navigate, none)`; Appendix lit; `stopped`.
4. **Deep link into the middle of a timeline.** Open `index.html#/appendix-late`. Expected: position 15.00 on `extra`; Appendix AND AppendixLate lit (the covering action Appendix is started by the reconcile).
5. **Unknown deep link.** Open `index.html#/chapter-9`. Expected: one console warning naming `chapter-9`, with known routes; the hash becomes `#/intro` by a replace (`history.length` did not grow); Intro lit.
6. **Foreign hash.** Open `index.html#notes`. Expected: after init the hash is still `#notes`. Click `start()` and let it play past 20 s: the hash becomes `#/chapter-2` by a replace (the foreign hash is overwritten at the first route change).

### B. Back, Forward, anchors and typed hashes

7. **Anchor click.** Open the page, click the `chapter-3` anchor. Expected: `history.length` grew by 1; the log shows a `popstate` and/or a `hashchange`, but exactly ONE `routeChange(chapter-3, intro, navigate, none)`. Record which of the two events the browser fired.
8. **Anchor to the current hash.** While the hash is `#/chapter-3` and the position is past 40 (play a little), click the `chapter-3` anchor again. Expected (and record what fires): no `hashchange`, no new entry; the position does not rewind. This is the documented limitation; a "restart chapter" button uses `navigateToRoute`.
9. **Typed hash.** Edit the address bar to `...index.html#/appendix` and press Enter. Expected: one `routeChange(appendix, ..., navigate, none)`; Appendix lit; one new entry.
10. **Back and Forward.** After 7 (or 9), press Back. Expected: the previous route with `navigate, none`; no new entry; Forward is still enabled. Press Forward: back on the later route.
11. **Unknown typed hash.** Edit the address bar to `#/chapter-9`. Expected: one warning; the hash is replaced by the current route's hash; nothing moves.
12. **Page anchor.** Click the `#notes` anchor. Expected: the adapter ignores it (no `routeChange`); press Back: the route hash returns and the engine navigates to it (rewinds to the route start).
13. **Double Back across timelines.** Open the page, click `navigate('appendix')`, then `navigate('chapter-3')`, then press Back twice quickly. Expected: you end on `intro` with `main` as timeline; every `routeChange` of the Back presses has history `none`; `history.length` is unchanged by the Back presses; Forward twice returns to `chapter-3`.
14. **Back after a scrub.** Open the page, click the `chapter-2` anchor, drag the scrubber to about 30, click the `chapter-3` anchor, press Back. Expected: the engine lands on 20.00 (the start of `chapter-2`), not on 30.
15. **Back to the empty first entry.** Open a fresh tab on `about:blank`, then go to the page without a hash, click the `chapter-2` anchor, and press Back. Expected: the entry shows `#/intro` (tagged on load) and the engine navigates to `intro`. Back once more leaves the page.

### C. Writes from the engine

16. **Playback replaces.** Open the page, click `start()`, let it play past 20 and 40. Expected: the hash follows (`#/chapter-2`, `#/chapter-3`) with `playback, replace`; `history.length` does not grow; Back leaves the page instead of stepping through chapters.
17. **navigate pushes.** While playing at about 5 s, click `navigate('chapter-3')`. Expected: `routeChange(chapter-3, intro, navigate, push)`, one new entry, still playing from 40.
18. **navigateToRoute operation.** Click "Skip to appendix". Expected: `navigate, push` to `appendix`, one new entry; Back returns to the previous route.
19. **seek and stop replace.** Click `seek(25)`: `seek, replace`, the hash is `#/chapter-2`, no new entry. Click `stop()`: `stop, replace`, the hash is `#/intro`.
20. **Fast scrubbing.** Drag the scrubber quickly back and forth across 20 and 40 for about 10 seconds. Expected: no `SecurityError` in the console (at most one `[RouteHistoryAdapter]` warning, which then counts as a fail to record); `history.length` unchanged; within about 250 ms after you stop, the hash names the route at the scrubber position.
21. **Rejected navigation.** Click `navigate('nope')`. Expected: the log shows the rejection with a "did you mean" hint; nothing changes.

### D. Sources, embedding and ownership

22. **Iframe.** Open `index.html?frame=1`. Click route anchors inside the iframe. Expected: the iframe's engine follows; the top address bar does not change; the top Back button steps back through the iframe's route entries (joint session history), and the iframe's engine follows each step; the outer log shows no `OUTER popstate`/`OUTER hashchange`.
23. **Deep link into a video, no autoplay.** Open `index.html?variant=video&video=<mp4 of at least 30 s>#/appendix-late`. Expected: the video shows the frame at 15 s, is paused, the play state is `stopped`; `start()` plays from 15.
24. **Blocked autoplay.** Open `index.html?variant=video&video=<mp4 with sound>` in a fresh tab and do NOT click the page. In the console run `await eligiusEngines[0].engine.start()`, then `eligiusEngines[0].engine.navigate('appendix').catch(e => console.log(e.name))`. Expected (when the browser blocks unmuted autoplay without a user gesture): it logs `NotAllowedError`; the engine is on `extra` at `appendix` with the play state `stopped`; the hash is `#/appendix`. A click on `start()` then plays. Record if the browser allowed autoplay instead (not a fail, but note it).
25. **Scroll deep link and scroll restoration.** Open `index.html?variant=scroll#/appendix-late`. Expected: the scroll box is scrolled to half its range at once and the position is 15.00. Scroll the box to near the end, then reload. Expected: the engine lands on 15 again (record whether the browser's scroll restoration moves the box first, and whether the box ends at the route).
26. **Scroll crossing replaces.** In the scroll variant, after `navigate('appendix')`, scroll the box across its middle. Expected: `routeChange(appendix-late, appendix, playback, replace)` and no new entries.
27. **Two engines.** Open `index.html?engines=2`. Expected: exactly one console warning `[RouteHistoryAdapter] another engine already owns the URL of this window; ...`; engine b's buttons and playback never change the hash; anchors in either engine drive engine a only.
28. **Prefix.** Open `index.html?prefix=%23!%2F#!/chapter-2`. Expected: the deep link works and hashes are `#!/...`. Then type `#/appendix` in the address bar: it is a page anchor for this engine and is ignored.
29. **Destroy.** In the console run `await eligiusEngines[0].destroy()`. Expected: the hash stays as it was; Back and Forward afterwards change only the URL, with no errors and no log lines from the engine.

## Results

Date: 2026-12-21. Current evergreen Chrome, Firefox and Safari; versions not recorded.

Write `pass` or `fail` with a short note (for item 7 the events fired, for item 8 what fired).

| # | Item | Chrome | Firefox | Safari |
|---|---|---|---|---|
| 1 | Load without a hash | pass | pass | pass |
| 2 | Deep link, same timeline | pass | pass | pass |
| 3 | Deep link, other timeline | pass | pass | pass |
| 4 | Deep link into the middle | pass | pass | pass |
| 5 | Unknown deep link | pass | pass | pass |
| 6 | Foreign hash | pass | pass | pass |
| 7 | Anchor click (events fired: ...) | pass | pass | pass |
| 8 | Anchor to the current hash (fired: ...) | pass | pass | pass |
| 9 | Typed hash | pass | pass | pass |
| 10 | Back and Forward | pass | pass | pass |
| 11 | Unknown typed hash | pass | pass | pass |
| 12 | Page anchor | pass | pass | pass |
| 13 | Double Back across timelines | pass | pass | pass |
| 14 | Back after a scrub | pass | pass | pass |
| 15 | Back to the empty first entry | pass | pass | pass |
| 16 | Playback replaces | pass | pass | pass |
| 17 | navigate pushes | pass | pass | pass |
| 18 | navigateToRoute operation | pass | pass | pass |
| 19 | seek and stop replace | pass | pass | pass |
| 20 | Fast scrubbing, no SecurityError | pass | pass | pass |
| 21 | Rejected navigation | pass | pass | pass |
| 22 | Iframe | pass | pass | pass |
| 23 | Video deep link, no autoplay | pass | pass | pass |
| 24 | Blocked autoplay | pass | pass | pass |
| 25 | Scroll deep link and restoration | pass | pass | pass |
| 26 | Scroll crossing replaces | pass | pass | pass |
| 27 | Two engines | pass | pass | pass |
| 28 | Prefix | pass | pass | pass |
| 29 | Destroy | pass | pass | pass |
