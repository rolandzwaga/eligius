# Spec 010 GSAP: ScrollTrigger browser gate (phase 4)

This gate decides whether a ScrollTrigger position source (idea I4, phase 5 of [roadmap.md](roadmap.md)) is worth building, and with which options. Dropping it is an accepted outcome. No source code is written before the result is recorded here.

The page [browser-check/scroll-gate.html](browser-check/scroll-gate.html) shows the same scroll story twice, without Eligius:

- **Left, what Eligius has today**: the offset mapped to a position as `ScrollPositionSource` does it, the picture held in place with CSS `position: sticky`, snap points with CSS `scroll-snap`.
- **Right, ScrollTrigger**: `pin`, a `snapTo` function, and a paused proxy tween with `scrub` for smoothing. Phase 5 would not use `scrub`: increment 5.3 smooths with a tween of its own, so its trigger has no animation. The answers that depend on `scrub` therefore say nothing about snap in phase 5.

The page measures most of the answers by itself. A person is needed for real gestures, for Safari and a touch device, and for the final judgement.

## Results (for the owner)

Date and browser versions: ...

Write `pass` or `fail` with a short note. The steps for each question are below the decision rules.

| # | Question | Chrome | Firefox | Safari | Touch device |
|---|---|---|---|---|---|
| a | An instant programmatic scroll does not start a snap | | | | |
| b | A user scroll snaps, touch momentum included | | | | |
| c | The position at a snapped offset equals the snap point at five scroll heights, after the 1 px correction | | | | |
| d | Killing a running snap or scrub tween holds the offset | | | | |
| e | `disable(true)` then `enable()` restores pin and spacer without moving the offset | | | | |
| f | A content height change followed by `refresh()` keeps the position | | | | |
| g | Back with browser scroll restoration does not move the page after a programmatic scroll | | | | |
| h | After `kill()` nothing of this trigger is left on the page | | | | |

- Is the left column good enough? (yes or no, and why): ...
- Kept options (snap, smoothing, pin): none
- Decision (build phase 5, or drop I4): **I4 is dropped** (owner, 2026-12-24), on the measurements below. The manual steps were not run, so the cells above stay empty.

## Decision rules

From the roadmap:

1. (a), (c) or (d) fails: no snap.
2. (e) fails: no pin, use `position: sticky`.
3. (b), (f) or (g) fails: a documented limit, or the option is dropped.
4. If neither snap nor smoothing survives, or the owner judges the left column good enough, I4 is dropped and phase 5 is not run.

The rules leave two things open, so the owner decides them:

- **(h) has no rule.** Suggestion: a documented limit, because what is left is small and does not grow on one scroller. That holds only when the source ends its trigger as described under "(h)" below. With `kill(true)` alone it does grow.
- **No question decides smoothing on its own.** (d) shows that ScrollTrigger's `scrub` can be stopped; phase 5 would use a tween of its own, which it can always stop. Whether it is worth having is a matter of how it feels, see "Judgement" below.

## What to do by hand

### Setup

1. In the repository root run `npx --yes http-server -c-1 -p 8080 .` (no build is needed).
2. Open `http://localhost:8080/specs/010-gsap-integration/browser-check/scroll-gate.html`. Set the browser zoom to 100%.
3. For the touch device: connect it to the same network and open the same address with the IP address of the computer instead of `localhost`. The firewall may ask for permission. iOS needs version 16.4 or later (import maps).
4. **In every browser, first click `run the automatic checks`** (or add `?auto=1` to the address). It takes about four minutes. Keep the tab visible and touch nothing. The table then shows `PASS`, `FAIL` or `NEEDS A PERSON` per question. A line with `NOT OK` is the reason for a `FAIL`; a line with `also measured` does not count.
5. Copy each result into the table above, after the steps below.

The settings above the columns build the right column again when you change them. The read-out below each column shows the offset, the progress and the position. The log at the bottom says where a scroll or a seek ended.

### Steps per question

**(a) Seek without a snap.** Start with `snap` ticked, smoothing `0`, `pinSpacing` `false` and the workaround not ticked. Steps 1 and 2 decide the question.
1. Click `seek between two snap points (3.5 s)` and wait 2 seconds. Expected: neither picture moves afterwards. The log says for the right column: position 3.5 s, offset as asked for (less than 1 px of rounding). Measured in Firefox: the position is slightly off, because the snap moves the offset by a fraction of a pixel. Write that down as "fail, less than 1 px".
2. Scroll the right column with the wheel, and click the button while it still moves. Expected: the same as in step 1.
3. Only where step 1 or 2 was off by less than 1 px: tick `workaround for (a)` and do both again. Expected: position 3.5 s exactly.
4. For information, it does not count, because phase 5 does not use `scrub`: untick the workaround, set smoothing to `0.4` and do step 1 again. Measured in Chrome and Firefox: the right column runs away to another place. With the workaround ticked it stays at 3.5 s.

**(b) Real gestures.** Only a person can answer this. Untick the workaround, set smoothing to `0`, and use the right column.
1. Scroll a little with the mouse wheel and stop. Expected: within about a second it glides to a snap point by itself, and the log says `on the snap point`.
2. Do the same with a flick on a trackpad, by dragging the scrollbar and letting go, and with Page Down after a click in the column. (Firefox and Safari may not tell a page about a drag of the scrollbar. Then the log stays silent and the read-out below the column shows where it ended.)
3. On the touch device: flick with a finger and let go. Expected: it runs out and then glides to a snap point, without a jump back during the movement.
4. On the touch device: drag, and hold the finger still on the glass for 2 seconds. Expected: nothing moves under the finger, and the log says nothing yet. Let go: it glides to a snap point, and about 2 seconds later the log says `on the snap point`.
5. Flick again while it glides. Expected: it follows the finger at once.
6. Do the same in the left column and compare.

**(c) Exact position at a snap point.** The automatic check does the five heights. By hand: scroll the right column so that it snaps. Expected: the read-out says `(exactly a snap point)`. Repeat with a browser zoom of 67%, 110% and 150%, because the zoom changes the rounding.

**(d) Stop a snap and the smoothing.**
1. Scroll the right column a little, and click `pause / resume` as soon as it starts to glide by itself (it takes at most 0.6 s, so try a few times). Expected: it stops at once and stays there. Click again to resume, and scroll: it snaps again.
2. Set smoothing to `3`, untick `snap`, scroll, and click `pause / resume` while the ball still moves. Watch the line `smoothed` in the read-out below the right column, not the ball: the page stops drawing the ball when it is paused, whatever the smoothing does. Expected: the number after `smoothed` stands still at once and stays the same.
3. Click `pause / resume` again. Expected: the ball jumps to the place that belongs to the scrolled text, without smoothing.

**(e) Stop and start.** Untick `snap`, set smoothing to `0` and `pinSpacing` to `false`.
1. Click `seek between two snap points (3.5 s)`, then `stop / start`. Expected: the position is 0, and in the right column the picture is no longer held (it scrolls away with the text). Click it again. Expected: the picture is back in its place and the offset is the same as before.
2. Set `pinSpacing` to `padding` and do it again. Measured in Chrome and Firefox: the right column is at the top afterwards, so this fails.
3. Set `pinSpacing` back to `false`. The questions below need it.

**(f) Another content height.** Check that `pinSpacing` is `false`. Tick `snap`. Click `seek to the snap point 4.7 s`, then `change the content height`. Expected if the question passes: the position in the log is the same before and after. Measured: the right column keeps the offset, so the position is halved, and the next snap goes to another snap point. The left column stays at 4.7 s (Chrome shows 4.69962 s).

**(g) Back.** Untick `snap` (otherwise a failure of (a) shows up here), and check that smoothing is `0` and `pinSpacing` is `false`. Click `create again`, then `prepare Back`, wait until the log says `Ready`, and press the Back button of the browser (on the touch device also try the swipe from the edge). Expected: 2 seconds later the log says position 3.5 s for the right column. The automatic check does the same with the page itself as the scroller, and with a reload.

**(h) Destroy.** Tick `snap` and check that `pinSpacing` is `false`. Scroll the right column until it has snapped, then click `destroy`. Expected if the question passes: neither column moves, and the log shows an empty stage style and no listeners on the scroller. Measured: the stage style is empty, but three listeners (`scroll`, `wheel`, `wheel`) are left, so this fails. After that the right column scrolls freely, without snaps, and the picture is not held.

### Judgement

Click `create again`. Keep `snap` ticked and `pinSpacing` at `false`. Set smoothing to `0`, then to `0.4` with the workaround ticked. Scroll both columns with the wheel, a trackpad and a finger, slowly and fast.

- Does the picture on the right shake or lag while you scroll? Inside a scroller, ScrollTrigger holds it in place with a transform from JavaScript, while the browser may scroll on another thread. The left column has no such risk.
- Is snapping nicer on the right than on the left (try `mandatory` and `proximity`)?
- Is smoothing worth a dependency?

If the left column is good enough, drop I4.

## Measured without a person

Date: 2026-12-24. gsap and ScrollTrigger 3.15.1, on Windows 11, both browsers headless at a device pixel ratio of 1 unless a line says otherwise: **Chrome 159.0.8154.113** and **Firefox 162.0.2**. No console errors or warnings in any run. Safari and a touch device were not available.

These are the results of the page itself (`?auto=1`). They do not fill in the table for the owner.

| # | Chrome | Firefox | Numbers |
|---|---|---|---|
| a | PASS | FAIL | 7 seeks each, with snap and without `scrub`, as phase 5 would use it. Chrome: 0 snaps started, 0 px. Firefox: 7 snaps started, each moving the offset by at most 0.45 px, after which the position is no longer exact. Chrome fails in the same way when the device pixel ratio is not 1, see below. Not counted, and different in every run: with `scrub` 0.4, Chrome moved after 5 of 7, at most 915 px, and Firefox after 7 of 7, at most 821.45 px |
| b | NEEDS A PERSON | NEEDS A PERSON | 5 of 5 scrolls by a script snapped. See "Simulated input" |
| c | PASS | PASS | 20 of 20 exact (4 snap points at 1000, 1777, 2347, 4999 and 12345 px). At most 0.47 px away. Without the 1 px correction only 7 of 20 are exact, and 7 rest before the snap point |
| d | PASS | PASS | Snap and scrub, each stopped in two ways: moved 0 px in at least 1.5 s |
| e | FAIL | FAIL | `pinSpacing: false`: offset, spacer (360 px) and picture are restored exactly. `pinSpacing` padding: the offset goes from 1432 px (Firefox 1431.67) to 0 and stays 0 |
| f | FAIL | FAIL | Height doubled at 4.7 s: the offset stays 1103 px, so the position is 2.35 s, and 2 s later it has snapped to 2.2 s |
| g | FAIL | FAIL | A scroller element: 0 px moved with Back between two hashes, reload, and Back from another page. The page as scroller: 0 px with reload and Back from another page, but Back between two hashes moved it by 1448 px (Firefox 1447.8), to the offset the browser remembered |
| h | FAIL | FAIL | Ended with `revert()` of a `gsap.context()` that does not hold the snap tweens (see below). Ended directly after create, during a scroll, during a snap, and at rest after two snaps: no trigger, tween, delayed call, pin-spacer or inline style is left, and the offset does not move. Left behind: three listeners on the scroller (`scroll`, `wheel`, `wheel`) and a reference to the scroller. With `kill(true)` alone more is left |

### What is behind the failures

Each cause was looked up in `node_modules/gsap/ScrollTrigger.js` (line numbers of 3.15.1).

- **(a) without scrub, the case of phase 5.** ScrollTrigger rounds the target to whole pixels (`:1131`) and starts a tween when the offset is on a fraction of a pixel. Firefox kept fractions at every ratio tried (0.67, 1 and 1.25). Chrome keeps them when the device pixel ratio is not 1: with 1.25, a snap started after 3 of 7 seeks and moved at most 0.8 px. So Chrome passes at a ratio of 1, and what is left of the failure elsewhere is a movement of less than 1 px.
- **The movement of less than 1 px has a visible consequence.** After it, the scroller is no longer at the programmatic offset, so ScrollTrigger treats the place as one the user scrolled to. In Firefox, seek(6.1) with snap, then `disable(true)` and `enable()`, moved the scroller from 1432 to 1103 px, the snap point of 4.7 s. Chrome at a device pixel ratio of 1 stayed at 1432 px. This sequence was not measured with the workaround below.
- **(a) with scrub, which phase 5 does not use.** `snapTo` does not get the progress of the scroller, but the place where its velocity would take it (`:1117-1128`). With `scrub` that is the velocity of the smoothed animation, which still moves after an instant scroll. So "return the given progress" does not mean "stay here". Without an animation on the trigger, ScrollTrigger uses the progress of the scroller itself, which is at rest. This is one more reason to smooth with a separate tween. The page shows it as "also measured".
- **A workaround for (a) exists.** With `inertia: false`, and with an offset within 1 px of the programmatic one treated as unchanged, the position stayed exact after all seeks in both browsers, with and without scrub. ScrollTrigger still starts a snap of less than 1 px on fractional offsets, so the question as written still fails there, but nobody can see it. User scrolls still snap (5 of 5). The owner decides whether rule 1 applies to this.
- **(c) depends on the browser zoom.** Chrome passed at device pixel ratios of 0.8, 1, 1.1, 1.25, 1.5 and 2. It failed at 0.67 (what a browser zoom of 67% gives): one snap point at 4999 px and one at 12345 px were 1.2 px away. One of four earlier runs at 0.67 also missed a snap point at 1777 px. That was probably an error of the page: it could take a snap of less than 1 px that a seek had started, see (a), for the snap after the scroll. In Firefox this gave a false failure in 2 of 8 runs; since the repair it did not happen in 8 runs, nor in 2 runs of Chrome at 0.67. A tolerance of half a CSS pixel plus half a device pixel would cover the 1.2 px. Firefox passed with the same numbers at 0.67, 1 and 1.25.
- **(d) has a trap.** After `getTween(true).kill()` ScrollTrigger keeps the dead tween and **never snaps again** (`:1114-1116`, `:1753`), and a scrub tween that is killed no longer follows the scroll. `disable(false)` followed by `enable(false, false)` stops both, and both work again afterwards (`:1861-1874`). Increment 5.3 would have to use that.
- **A stopped scrub does not catch up.** It stays where it was stopped until the next scroll, also after `enable(false, false)`: paused on its way to 6.0 s and resumed, it still showed 3.6 s seconds later. So an activation has to set the smoothed value to the current offset itself. The page does that in `resume()` and `start()`, and phase 5 needs the same for its own tween.
- **(e).** With padding, the pin-spacer is what makes the content high. `disable(true)` removes it, the browser moves the offset to 0, and `enable()` does not restore it (`:1867`). A trigger over a scroller whose content has its own height needs `pinSpacing: false`, and that passes.
- **A pin needs `overflow-x: hidden`.** ScrollTrigger rounds the width of the pin-spacer up to whole pixels (`:663`, `:197-200`). In a column of 542.67 px this gave a horizontal scrollbar, which made the scroll range 15 px longer than the trigger had measured, and every snap missed its point by 15 px. The page sets `overflow-x: hidden` for that reason.
- **(f).** `refresh()` measures the range again and keeps the offset, not the position. A seek to the old position after `refresh()` works: exact, and nothing moved it afterwards by more than 0.18 px. ScrollTrigger does not notice a content change by itself: the range was still 2347 px, 0.6 s after the height had doubled.
- **A refresh rounds the offset.** ScrollTrigger also refreshes after a resize of the window, and then writes the offset back in whole pixels. In Firefox seek(6.1) became 6.10141 s; with the workaround for (a) it stayed 6.1 s.
- **(g) is the browser, not ScrollTrigger.** Without any trigger the page moved by the same distance. With `history.scrollRestoration = 'manual'` it moved 0 px, **but that assignment does not last on a page that uses ScrollTrigger**. ScrollTrigger remembers the value it finds when it starts (`:2027`) and writes it back at the end of every full refresh (`:561`, `:455-457`), for example after a resize of the window or when a pinned trigger is created. Measured: after `'manual'` and one `ScrollTrigger.refresh()` the value was `'auto'` again, and Back moved the page by 1448 px (Firefox 1447.8). `ScrollTrigger.clearScrollMemory('manual')` lasts: 0 px, with and without a refresh. Setting `'manual'` before ScrollTrigger is loaded also survived a refresh (tried in Chrome). This is a setting for the whole page, so it belongs to the host, not to a position source. `ScrollPositionSource` has the same limit when the page itself is its scroller.
- **(h) depends on how the trigger is ended.** Three ways were measured, with the same results in both browsers unless noted:
  - **`kill(true)` alone** leaves `translate: none; rotate: none; scale: none` on the pinned element and `scroll-behavior: auto` on the scroller (`gsap.set` calls, `:1208` and `:1094`). It only pauses the delayed call that starts a snap (`:1111`, `:1872`). When that call has not fired yet, so directly after create or during a scroll, it stays on `gsap.globalTimeline` for good, and holds the trigger and its elements. Ten triggers created and killed on one scroller left ten of them.
  - **`revert()` of a `gsap.context()`** in which the trigger was created removes the inline styles, but it has a trap. The context also records the tween of every snap, so `revert()` **scrolls back to where the first snap began**: 634 px after two snaps. It can also leave one delayed call, because a snap tween that is killed starts that call again (`:1149`).
  - **The same, without the snap tweens**, leaves no style, tween or delayed call and does not move the offset. The page takes each snap tween (`getTween(true)`) out of `context.data` in the `onStart` of the snap, and calls `disable(false)` and `enable(false, false)` before `revert()`. **Increments 5.2 and 5.3 have to end their trigger this way**, or give back the styles and the offset themselves. `context.data` is not in the documentation of GSAP, so an update of GSAP can change it.
- **What no way removes.** Three listeners on the scroller, and a reference to the scroller in an internal list. Ten more triggers on the same scroller added neither listeners nor references. In Chrome, after a forced garbage collection, the scroller of the left column was gone and that of the right column was still in memory, also with the context. A page that creates a new scroller each time therefore grows. For the whole page ScrollTrigger keeps 14 listeners on window, document and body, and one `requestAnimationFrame` call per frame, for as long as the page lives.

### Simulated input

Input events sent through the debugging protocol of the browser. They use the real scrolling of the browser, but **they are not a hand on a wheel, a trackpad or a screen**, so they do not answer (b).

| Input | Chrome, right column | Firefox, right column |
|---|---|---|
| Mouse wheel, 6 notches, then 1 notch | both snapped | both snapped |
| Page Down twice | snapped | snapped |
| Scrollbar dragged and released | snapped | not tried |
| Touch: two flings with momentum, and a slow drag back | all snapped, after the momentum had ended | did not scroll at all, so nothing was measured |
| Touch: a drag, held still for 2.5 s, then released | did not move while held, snapped after the release | not tried |

### The left column, for comparison

- **A content height change keeps the position.** At the snap point 4.7 s the browser moved the offset from 1103 to 2206 px by itself, with `mandatory` and with `proximity`. This is better than the right column.
- **A seek between two snap points.** With `mandatory` the browser puts the offset on a snap point (seek(3.5) landed at 1103 px instead of 821 px). The reported position is still exactly 3.5 s, because the source remembers what it was asked for, but the scrolled text belongs to another moment. With `proximity` the offset stayed where it was asked for (three seeks, all far from a snap point).
- **A snapped offset is not exactly the snap point.** `ScrollPositionSource` has no 1 px correction. In Chrome all three snap points gave a position just before the route (2.19855 s for 2.2 s), in Firefox two of three (2.19997 s). The route would then not be the current one, and an action that starts there would not have started. Fixed on 2026-12-24 as part of 4.7.0, at the request of the owner: `ScrollPositionSource` reports exactly the route within one pixel of it. Measured with the built package and CSS `scroll-snap` at five scroll heights, in headless Chrome and Firefox at device pixel ratios of 1 and 0.67: 15 of 15 snaps on the route in each, against 0 to 2 of 15 without the change.

### What the rules would say

If Chrome and Firefox give the owner the same results as here:

- **Snap, as phase 5 would build it (without `scrub`).** (c) and (d) pass. (a) passes in Chrome at a device pixel ratio of 1. In Firefox, and in Chrome at other ratios, it fails by less than 1 px, and in Firefox a later stop and start then went to another snap point. Read strictly, rule 1 then says no snap. The owner can also accept the workaround for (a), after which the position is exact everywhere. The large jumps with `scrub` are no reason to drop snap.
- **Pin.** Rule 2 says no pin, unless only `pinSpacing: false` is offered, which does what `position: sticky` already does.
- **(f) and (g)** are documented limits, and so is **(h)** if the owner follows the suggestion above.
- **Smoothing** is not decided by a rule. If snap is dropped, it is the only thing that the left column does not have.
