# The rulebook in LEO form: bubble sort

`bubble-sort.leo` is the live-coding rulebook of the LEO journal paper as a LEO plan. It is a short lesson that builds a bubble-sort visualizer, and it applies all 22 rules, each named with the paper's identifier (R_REHEARSE, R_ORDER, …). The lesson starts with the code, so the rules for planning and starting a lesson are gathered in one note at the end; every other rule has a note of its own at the moment it applies:

- **First:** R_STARTER.
- **While coding:** R_ALOUD, R_ORDER, R_MICROSTEPS, R_CHECKPOINT, R_MATERIAL, R_CUE, R_LOOKALIKE, R_IMPROV, R_DEBUG, R_COMMENT.
- **After the lesson:** the assignment, R_FEEDBACK, R_REVIEW.
- **The last note, for planning and starting a lesson:** R_REHEARSE, R_SPEED, R_INTERESTING, R_PASTE, R_EDITOR, R_VISIBILITY, R_FIRST, R_ROUTINE, R_MONITOR.

The lesson calls `bubbleSort` and writes it as a stub that logs the array. Inside the stub it then calls `swap` once, on the first two bars, which are out of order, with a second log before the call, so that the console shows the array before and after the swap (after it, the second bar is the biggest), and writes `swap`. The two logs stay outside the loops that follow, so from then on they show the array before and after the sort. That one call is then wrapped in the loop of a pass, and the passes in a `do … while`. It has two planned mistakes (R_REHEARSE):

- a `<` that sorts in reverse (a logic error);
- an `await` without `async` (a syntax error).

`bubble-sort_start/` is the starting code (R_STARTER). `script.js` holds only a fixed array, the same on every screen, and the lesson types everything else below it. `index.html` has the style and its own script, which draws the array as ten black bars into the global `container` (an element's id is a global in the browser) and redraws them every 100 ms. The bars therefore always show the array: the lesson only changes the array, never calls the drawing code, and the class never needs to read it. The lesson types about 440 key presses, about 5.5 minutes at 80 correct keystrokes a minute (R_SPEED).

## Open it

Double-click `bubble-sort.leo`; the LEO installer associates `.leo` files. Or, in LEO, use File → Load Plan (`Ctrl+O`).

## Read it in the simulator

1. In a browser, open [the simulator on `bubble-sort.log`](https://anonymousconference273.github.io/web-programming/tools/simulator.html?log=https://raw.githubusercontent.com/gniziemazity/LEO-js/main/plans/rulebook-demo/bubble-sort.log&autoplay=1). `bubble-sort.log` is an artificial lesson log that LEO built from the plan. Or, with the plan open in LEO, choose **Tools → Simulator** (it needs Python on the PATH).
2. The replay stops at every note, question and go-to, as LEO does in class, and shows it under the code. Press **▶︎** to continue.
3. The code is typed on the left, and the page runs on the right: you see the bars change at every checkpoint, and sort one swap at a time at the end. The **Dev Tools** pane under the page is its console, as the class sees it in the browser: the array, logged before and after the swap, and the planned `SyntaxError` in red. Drag the line above it to make it taller; its caret folds it.

## Teach it

1. Copy the two files from `bubble-sort_start/` into a folder.
   - Open the folder in VS Code, using LEO's recommended settings: no suggestions and no auto-closing (R_EDITOR).
   - Open `index.html` in a browser with the developer tools (console) open, beside the editor (R_VISIBILITY).
2. In LEO, press **▶︎** (Start auto-typing) or `Ctrl+P`. Any letter key (a–z) types the next character.
3. A note, question or go-to pauses the lesson. Press **OK**, or `Ctrl+Enter`, to continue. "Go to Dev Tools" is a checkpoint (R_CHECKPOINT): switch to the browser, reload, and look at the bars and the console.
4. Walk the room with the phone (R_MONITOR). Press the QR button (𖣯) in LEO's toolbar and scan the code; then tap the keyboard pad to type.

## What was checked

The plan was replayed with LEO's own engine from `bubble-sort_start/`, and the page (`index.html` with the lesson's `script.js` at that moment) was run at each of the eight checkpoints; the start, the planned syntax error and the finished code were also opened in a real browser window. Each checkpoint shows what its note says: the bars as they started, with the array logged by the stub; the first two bars swapped, the biggest now second, with the array logged before and after the swap; the smallest bar last (the planned `<`); the largest bar last after the fix; the bars sorted; the planned `SyntaxError` (`await is only valid in async functions`), with no bars drawn and `array is not defined` repeating in the console, because the error stopped all of `script.js` while the page's own redraw kept running; the bars sorted one swap at a time after the `async` fix; and the same sort with both logs commented out (R_COMMENT). Every go-to to an anchor finds it. On 2026-11-30 the pinned web page (VisuAlgo) was removed, R_MATERIAL now points at the page's own bars, and the log before the swap was added; the replay and every checkpoint were checked again.

`bubble-sort.log` was built from this version of the plan; after editing the plan, build a new one with **Tools → Simulator** and copy it from `logs/` over `bubble-sort.log`, with `lessonFile` set to `bubble-sort.leo`.
