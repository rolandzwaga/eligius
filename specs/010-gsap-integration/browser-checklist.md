# Spec 010 GSAP: manual browser checklist

The specs run tweens against the real gsap package under jsdom, but jsdom has no layout, computes no transform matrices, plays no media and renders nothing. This checklist covers that part in real browsers. The owner runs it in Chrome, Firefox and Safari **before `npm publish` of 4.7.0**, and records each item as pass or fail in the results table at the end.

Items 1 to 8 are for phase 1 (tweens), items 9 and 10 for phase 2 (choreographies), items 11 to 16 for phase 3 (Flip jumps). Phase 5 was dropped, so there are no more items.

## Setup

1. `npm run build` in the repository root (the page loads `dist/index.mjs`, and gsap from `node_modules`).
2. For items 11 to 16, make the Flip recipe as JavaScript, in the gitignored folder `browser-check/recipe`. Run this in the repository root, and again after each change of the recipe:

   ```
   npx tsc src/recipes/gsap/flip-jumps.ts --outDir specs/010-gsap-integration/browser-check/recipe --target es2022 --module esnext --skipLibCheck
   ```

3. Serve the repository root over http (ES modules do not load from `file://`), for example `npx --yes http-server -c-1 -p 8080 .`
4. Open `http://localhost:8080/specs/010-gsap-integration/browser-check/index.html`. Keep the tab visible: a hidden tab gets no animation frames. Keep the DevTools console open.

The links at the top of the page ([browser-check/index.html](browser-check/index.html)) open the variants, those for items 1 to 10 each with and without `loadGsap` in `initActions` (`load=0`). The page shows:

- **Left, "The engine"**: the engine that the buttons and the position slider control.
- **Right, "A fresh engine"**: whenever the left engine is at rest, the page creates a new engine and seeks it straight to the same position.
- **The verdict bar**: green `SAME` when the inline style of every tweened element equals that of the fresh engine, red `DIFFERENT` otherwise, with the totals since the page was loaded. While the timeline plays it says "pause to compare".
- **The style table**: the inline style in both engines, the authored inline style, and the computed values. `[as authored]` means that the tween left nothing behind.
- **The status line**, with the number of console errors, and **the log**. Problems are red.

`destroy()` logs whether the elements have their authored style again and how many animations GSAP still holds (must be 0). The left engine is `eligiusCheck.engine` in the console.

| Variant | Item | Query |
|---|---|---|
| Transform and opacity | 1, 8 | `?variant=basic` |
| Authored transform, `width: auto` | 2 | `?variant=authored` |
| 100 elements | 3 | `?variant=many` |
| Video | 4 | `?variant=video`, optionally `&video=<url>` |
| Slow source | 5 | `?variant=slow`, optionally `&delay=<ms>` |
| Iframe window | 6 | `?variant=iframe` |
| GSAP missing | 7 | `?variant=nogsap` |
| Host choreography | 9 | `?variant=choreography` |
| Language change during a choreography | 10 | `?variant=language` |
| Flip on one timeline | 11, 14 | `?variant=flip` |
| Flip across timelines | 12 | `?variant=fliptimelines` |
| Flip with replaced elements | 13 | `?variant=flipreplace` |
| Flipped wrapper, tweened child | 15 | `?variant=fliptween`, and `&both=1` for the failure |
| Language change during a flip | 15 | `?variant=fliplanguage`, and `&finish=0` for the failure |
| Flip after a slow end operation | 16 | `?variant=flipslow` |
| Flip to a video route | 16 | `?variant=flipvideo`, optionally `&video=<url>` |

The Flip variants also take `&duration=<seconds>` (default 0.8; use 3 to look closely), `&absolute=0` (absolute is on by default), `&scale=1` and `&nested=1`. In these variants:

- **The menu** at the top of the left engine is a `NavigationController`. The right engine has no menu and does not use the recipe, so `SAME` means that the finished flips left the inline styles as they would be without the recipe. The page compares by itself after every jump, once no flip runs.
- **The log** has one line per flip: how far the first picture of the flip is from the last one before the change, and how many other pictures the browser showed in between. Expected, unless an item says otherwise: at most 1 px, and 0 other pictures.

## Items

1. **Transform and opacity.** Open `?variant=basic`.
   - Click `start()`. Expected: the title slides in, the box moves right and back while it turns, and the three dots rise one after another, all smoothly.
   - Click `pause()` at a few moments. Expected: the picture stops at once and the bar says `SAME`.
   - Drag the slider slowly and quickly, in both directions, and stop at several places. Expected: the elements follow the slider, and the bar says `SAME` at every stop. Past 9 s every row says `[as authored]`.
   - Click `navigate('middle')`, then `open the deep link #/middle` (this reloads the page). Expected: position 4.500 both times, and `SAME`.
   - Click `stop()`: every row says `[as authored]`. Click `destroy()`: 5 of 5 elements have their authored style, 0 animations left.
2. **Authored inline transform, and `width: auto`.** Open `?variant=authored`.
   - Drag the slider from 0 to past 1 s and on to 8.9 s. Expected: nothing jumps when the tweens start. "shifted" keeps its 15 degree tilt while it moves from 40 to 240 px, "centred" stays centred while it turns, and "narrow" grows until its whole text is visible. `SAME` at every stop.
   - Drag past 9 s. Expected: all three elements look as they did at 0 s, and every row says `[as authored]`.
3. **100 elements.** Open `?variant=many`.
   - Click `start()`, then `reset the frame times` after 2 s, and let it play from there to about 9 s. Expected: "script + rendering" has a 95% value under 16 ms. Record the median, the 95% value and the maximum. Pause: `SAME`, 100 elements.
   - `script` is the time in the engine's frame handlers. "script + rendering" lasts until the browser's first task after the frame, so it leaves out work on other threads. Browsers round these times (Firefox and Safari to 1 ms). When in doubt, use a Performance recording in DevTools.
   - While paused between 1 and 9 s, click `seek that swaps the 4 tweens` five times. Each click ends four tweens on all 100 elements and starts four others. Record the "settled after" times from the log (or the length of the task in a Performance recording). There is no limit: this is a measurement. `SAME` after each click.
4. **Video.** Open `?variant=video` and pick a clip of at least 10 s that the browser can play.
   - Click `start()`. Expected: the box moves smoothly with the video.
   - Click `pause()`. Expected: both stop at once, and the box stays where it is. `SAME`.
   - Drag the slider in both directions while paused, then click `start()` and drag it while playing. Expected: the box is at the place that belongs to the picture of the video; `SAME` after a pause.
5. **A route whose source loads slowly.** Open `?variant=slow`.
   - Click `start()`, wait until the box moves, then click `navigate('slow')`. Expected: for 3 seconds the box keeps moving smoothly. Then the box has its authored style, and the title of the other timeline slides in from position 3.
   - The log says how many different pictures were shown while it waited. Expected: about as many as there were frames. One picture would mean that the tweens froze.
   - Click `pause()`: `SAME`. Click `navigate('start')`, drag the slider to about 6 s: `SAME`. Reload the page to repeat the slow load.
6. **An engine with an iframe window.** Open `?variant=iframe`. The elements are in the iframes (orange border).
   - Play, pause and drag the slider as in item 1. Expected: the box in the left iframe moves smoothly, `SAME` at every stop, `[as authored]` past 9 s. After `destroy()`: 1 of 1 elements has its authored style, 0 animations left.
   - The page gives the iframe's window to `EngineFactory`, so the engine runs on the frames of the iframe. The engine root is outside the iframe, because Eligius looks up selectors in the document that loaded it; a host operation of the page selects the box inside the iframe.
7. **GSAP missing.** Open `?variant=nogsap&load=0` and click `start()`.
   - Expected: the timeline plays (the position runs), the box keeps its authored style, and past 1 s exactly one error is reported, which says `npm install gsap`. After `pause()`: `SAME as the authored style`.
   - Open `?variant=nogsap` and click `start()`. Expected: the same with two errors, one from `loadGsap` during `init()` and one from `tween`, which tries again. Each further run of the action reports one more.
8. **Deep link with and without `loadGsap`.** In DevTools, turn on "Disable cache" and slow the network down (Chrome "Fast 4G", Firefox "Good 3G", in Safari a slow Network Link Conditioner profile), so that loading gsap takes visible time.
   - Open `?variant=basic#/middle` in a new tab, or reload it. Expected: the first picture has the tweens, and the log says so.
   - Open `?variant=basic&load=0#/middle` in the same way. Expected: the elements show their authored style first, and the tweens appear once gsap is loaded; the log gives the time. No errors, and `SAME` in the end. This flash is why the documentation recommends `loadGsap`.

9. **Choreography with staggers and sequential steps.** Open `?variant=choreography`.
   - Click `start()`. Expected: from 1 s the five bars grow from their base one after another, then the background turns dark blue, the bars move up one after another, stay for a moment, turn faint, fade in again, and move back while the caption slides in. All smoothly.
   - Click `pause()` at a few moments. Expected: the picture stops at once and the bar says `SAME`.
   - Drag the slider slowly and quickly in both directions. Go back several times from about 7 s to about 5.5 s, the gap before the bars turn faint. Expected: the elements follow the slider, and the bar says `SAME` at every stop. Past 9 s every row says `[as authored]`.
   - Click `stop()`: every row says `[as authored]`. Click `destroy()`: 7 of 7 elements have their authored style, 0 animations left.
10. **Language change during a choreography.** Open `?variant=language`. The underline is as wide as the title by itself; the choreography measures the title when it is built, for the width of the blue marker and the distance the red badge travels.
    - Drag to about 5 s and click `switch language`. Expected: the title turns into the longer Dutch text and the underline follows it at once. The marker and the badge take the Dutch width at the same moment, without a flicker, and the bar says `SAME`.
    - Drag past 9 s and back to 5 s. Expected: `SAME`, still with the Dutch width.
    - Click `start()`, and switch the language back and forth while it plays. Expected: no errors, no element jumps out of the picture, and after `pause()` the bar says `SAME`.
    - Drag past 9 s: every row says `[as authored]`, and the title has the current language.
11. **Flip on one timeline.** Open `?variant=flip`.
    - Click the menu items `grid`, `detail` and `list`, in any order. Expected: the three cards move and grow or shrink smoothly to their new places, the menu highlight follows, and the bar says `SAME` after every flip.
    - Click the item of the current route. Expected: nothing moves, and the log has a flip.
    - Use Back and Forward of the browser. Expected: the same morphs, and the URL follows.
    - Click `open the deep link #/detail`. Expected: after the reload the cards move from the list to the detail layout, because the page connects the recipe before `init()`. `SAME`.
    - Drag the position slider. Expected: the layout snaps, without a flip.
    - Click `grid`, then `start()`, and let it play past 7 s. Expected: card a grows at 6 s and shrinks at 7 s, both as a flip (the operations `captureFlipState` and `playFlip`). At 8 s the layout snaps to detail. Drag the slider to 6.5 s: card a is wide at once.
12. **Flip across timelines.** Open `?variant=fliptimelines`.
    - Click `appendix` (on another timeline), `grid` and `list` in the menu, and use Back and Forward. Expected: the cards morph as in item 11, `SAME` after every flip.
    - Click `switchTimeline('other')`. Expected: the same morph; the timeline then plays. `SAME` after `pause()`.
13. **Replaced elements; `absolute`, `scale`, `nested`.** Open `?variant=flipreplace&nested=1`.
    - Click `large` and `small`. Expected: the new elements a and c start at the place and size of the old ones and move from there, although their text is another. Card b disappears and appears without an animation. The name inside card a moves with its card. `SAME` after every flip.
    - Open it with `&scale=1&nested=1` and with `&nested=1&absolute=0`, and `?variant=flip` with `&scale=1` and with `&absolute=0`. Expected: `SAME` every time. With `scale` the content of the cards is stretched while they move. In `?variant=flip&absolute=0` the cards jump at the start of some flips and the log says by how much (over 100 px): the size of one card pushes the others away. That is a limit of Flip in a flex layout, and why the recipe says to use `absolute` or `scale`.
14. **Rapid clicks, and a jump during a running flip.** Open `?variant=flip`.
    - Click `three quick navigations`. Expected: one flip in the log, from the first layout to the last one.
    - Open it with `&duration=3`. Click `detail`, and click `grid` while the cards move. Expected: the cards jump to the detail layout and morph to the grid from there. `SAME`.
    - Click `detail`, and drag the slider to about 5 s while the cards move. Expected: `SAME` at the end.
    - Click `detail`, and `disconnect the recipe` while the cards move. Expected: the cards are in the detail layout at once, `SAME`. The menu now snaps. Click `connect the recipe`: it morphs again.
    - Click `list`, and `destroy()` while the cards move. Expected: 3 of 3 elements have their authored style, 0 animations left.
15. **A flipped wrapper with a tweened child.** Open `?variant=fliptween`.
    - Click `end` and `list` in the menu. Expected: the cards flip, and the name inside card a is turned, moved and faded as at 7 s from the first picture on. `SAME`.
    - Click `end`, and drag the slider between 5 and 9 s while the cards move. Expected: the name follows the slider, the flip goes on, `SAME` at the end.
    - Click `end`, then `start()`, and let it play past 10 s. `pause()`: `SAME`, every row says `[as authored]`.
    - The documented failure: open it with `&both=1&duration=3`, where card a itself is flipped and tweened. Click `end`, drag the slider past 10 s while the cards move, and wait. Expected: `DIFFERENT`, card a keeps a transform. This is why the recipe says to flip a wrapper and tween a child. The item passes when the log shows no error.
    - Open `?variant=fliplanguage&duration=3`, where a choreography in card a measures the card. Click `end`, and `switch language` while the cards move. Expected: the cards are in their new places at once, the marker is as wide as card a inside its padding, `SAME`.
    - The documented failure: open it with `&finish=0&duration=3` and do the same. Expected: the cards move on, and the bar says `DIFFERENT`, because the marker keeps the width that card a had when the language changed. This is why the recipe has `finish()`.
16. **A slow end operation, and a video route.**
    - Open `?variant=flipslow`. Click `end` and `grid` a few times. Expected: no flash, 0 other pictures in between.
    - Click `slow`, then `end`. Expected: the cards snap to a small list for 1 second (the half-changed layout, a documented limit), then the flip starts from the layout of `slow`. The log counts the pictures of that second. `SAME`.
    - Open `?variant=flipvideo` and pick a clip of at least 10 s. Click `clip` and `list`, and click `start()` followed by `clip`. Expected: the cards morph without waiting for the video to play, `SAME` (while it plays, after `pause()`). When the video needs time to load, the old layout stays until it has loaded.

## Results

Date and browser versions: ...

2026-12-23, owner: "all tests in the browser look fine, nice and smooth". The browsers and the measured times were not noted, so the cells below are still empty.

2026-12-24, owner, after phases 1 to 3 and the later fixes: "browser checks are all fine". The browsers and the measured times were not noted here either.

Write `pass` or `fail` with a short note (for item 3 the measured times, for item 8 the time from the log).

| # | Item | Chrome | Firefox | Safari |
|---|---|---|---|---|
| 1 | Transform and opacity | | | |
| 2 | Authored inline transform, `width: auto` | | | |
| 3 | 100 elements: frames (median, 95%, max) and the seek | | | |
| 4 | Video | | | |
| 5 | Route with a slow source | | | |
| 6 | Iframe window | | | |
| 7 | GSAP missing | | | |
| 8 | Deep link with and without `loadGsap` | | | |
| 9 | Choreography with staggers and sequential steps | | | |
| 10 | Language change during a choreography | | | |
| 11 | Flip on one timeline: menu, Back, Forward, deep link | | | |
| 12 | Flip across timelines | | | |
| 13 | Flip with replaced elements; `absolute`, `scale`, `nested` | | | |
| 14 | Rapid clicks, and a jump during a running flip | | | |
| 15 | Flipped wrapper with a tweened child, and the documented failure | | | |
| 16 | Slow end operation and video route | | | |
