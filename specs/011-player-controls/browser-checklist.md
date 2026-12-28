# Player controls: browser checklist

jsdom has no native slider, touch or click for a key, so the specs simulate those. The page [browser-check/index.html](browser-check/index.html) is for real browsers.

On 2026-12-28 a script ran items 1 to 6 with real mouse and key input in headless Chromium 139, Firefox 140 and WebKit 26 on Windows, and item 7 with emulated touch in Chromium. All passed. **Still to do by hand: item 7 on a real iPhone or iPad and a real Android phone, and item 8.**

## Setup

1. `npm run build`
2. `npx --yes http-server -c-1 -p 8080 .` in the repository root
3. Open `http://localhost:8080/specs/011-player-controls/browser-check/index.html`

## Items

1. **Drag.** Click Play, drag the handle, hold it still, move below the slider and let go there. The timeline waits while you hold, the red square follows the drag, and it plays on from where you let go. Drag while paused: it stays paused.
2. **Click on the track.** It jumps there and plays on.
3. **The end.** While playing, drag to the end and let go: the button says "Again", and a click plays from the start.
4. **Keys on the slider.** Arrows 1 second, Page Up and Page Down 10 seconds, Home, End. Quick presses add up. With `?rtl=1` the left arrow goes forward.
5. **Space on the focused button.** One press toggles once, without a parameter and with `?space=1`.
6. **Language and timeline.** "Nederlands" becomes bold, changes the button and the value text, and puts `?lang=nl` in the address. Reload, also without the parameter: still Dutch. "English" removes the parameter. "Other timeline" gives a slider of 40 seconds.
7. **Touch.** Repeat items 1 and 2 with a finger. Then swipe the page up, starting on the slider: the page scrolls and the timeline still plays.
8. **Screen reader** (VoiceOver, NVDA or TalkBack). The slider says "5 of 20 seconds", the button "Play" or "Pause".
