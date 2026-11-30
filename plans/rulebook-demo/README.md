# The rulebook in LEO form: bubble sort

`bubble-sort.leo` is the live-coding rulebook of the LEO journal paper as a LEO plan. It is a short lesson that builds a bubble-sort visualizer, and it applies all 22 rules, each named with the paper's identifier (R_REHEARSE, R_ORDER, …) in a note at the moment it applies. The lesson starts with the code, so the rules for planning and starting a lesson are gathered in a summary note at the end:

- **First:** R_STARTER.
- **While coding:** R_ALOUD, R_ORDER, R_MICROSTEPS, R_CHECKPOINT, R_MATERIAL, R_CUE, R_LOOKALIKE, R_DEBUG, R_IMPROV, R_COMMENT.
- **After the lesson, in one note:** R_INTERESTING, R_FEEDBACK, R_REVIEW.
- **The summary note, for planning and starting a lesson:** R_REHEARSE, R_SPEED, R_EDITOR, R_VISIBILITY, R_FIRST, R_ROUTINE, R_MONITOR, R_PASTE.

The lesson calls `bubbleSort` and writes it as a stub that logs the array, and the first checkpoint shows the array as it starts. Inside the stub, before the log, it then calls `swap` once, on the first two bars, which are out of order, and writes `swap`: at the next checkpoint the log shows the array after the swap, with the biggest value second. The log stays below the loops that follow, so from then on it shows the array after the sort. That one call is then wrapped in the loop of a pass, and the passes in a `do … while`. It has two planned mistakes (R_REHEARSE):

- a `<` that sorts in reverse (a logic error);
- an `await` without `async` (a syntax error).

`bubble-sort_start/` is the starting code (R_STARTER). `script.js` holds only a fixed array, the same on every screen, and the lesson types everything else below it. `index.html` has the style and its own script, which draws the array as ten black bars into the global `container` (an element's id is a global in the browser) and redraws them every 100 ms. The bars therefore always show the array: the lesson only changes the array, never calls the drawing code, and the class never needs to read it. The lesson types about 440 key presses, about 5.5 minutes at 80 correct keystrokes a minute (R_SPEED).

## Open it

Double-click `bubble-sort.leo`; the LEO installer associates `.leo` files. Or, in LEO, use File → Load Plan (`Ctrl+O`).

## Read it in the simulator

1. In a browser, open [the simulator on `bubble-sort.log`](https://anonymousconference273.github.io/web-programming/tools/simulator.html?log=https://raw.githubusercontent.com/gniziemazity/LEO-js/main/plans/rulebook-demo/bubble-sort.log&autoplay=1). `bubble-sort.log` is an artificial lesson log that LEO built from the plan. Or, with the plan open in LEO, choose **Tools → Simulator** (it needs Python on the PATH).
2. The replay stops at every note, question and go-to, as LEO does in class, and shows it under the code. Press **▶︎** to continue.
3. The code is typed on the left, and the page runs on the right: you see the bars change at every checkpoint, and sort one swap at a time at the end. The **Dev Tools** pane under the page is its console, as the class sees it in the browser: the array as the stub logs it, first as it starts and then after the swap, and the planned `SyntaxError` in red. Drag the line above it to make it taller; its caret folds it.

## Teach it

1. Copy the two files from `bubble-sort_start/` into a folder.
   - Open the folder in VS Code, using LEO's recommended settings: no suggestions and no auto-closing (R_EDITOR).
   - Open `index.html` in a browser with the developer tools (console) open, beside the editor (R_VISIBILITY).
2. In LEO, press **▶︎** (Start auto-typing) or `Ctrl+P`. Any letter key (a–z) types the next character.
3. A note, question or go-to pauses the lesson. Press **OK**, or `Ctrl+Enter`, to continue. "Go to Dev Tools" is a checkpoint (R_CHECKPOINT): switch to the browser, reload, and look at the bars and the console.
4. Walk the room with the phone (R_MONITOR). Press the QR button (𖣯) in LEO's toolbar and scan the code; then tap the keyboard pad to type.

## What was checked

The plan was replayed with LEO's own engine from `bubble-sort_start/`, and the page (`index.html` with the lesson's `script.js` at that moment) was run at each of the seven checkpoints and at the planned syntax error; the start, the planned syntax error and the finished code were also opened in a real browser window. Each checkpoint shows what its note says: the bars as they started, with the array logged by the stub; the first two bars swapped, the biggest now second, with the array logged after the swap; the smallest bar last (the planned `<`); the largest bar last after the fix; the bars sorted; the bars sorted one swap at a time after the `async` fix; and the same sort with the log commented out (R_COMMENT). The planned `SyntaxError` (`await is only valid in async functions`), which R_DEBUG's note shows the class, leaves no bars drawn and `array is not defined` repeating in the console, because the error stopped all of `script.js` while the page's own redraw kept running. Every go-to to an anchor finds it. Last checked on 2026-11-30, after the notes were rewritten and the plan went back to a single log.

`bubble-sort.log` was built from this version of the plan; after editing the plan, build a new one with **Tools → Simulator** and copy it from `logs/` over `bubble-sort.log`, with `lessonFile` set to `bubble-sort.leo`.
