[
  {
    "type": "comment",
    "text": "A rulebook for live coding lessons\n\nR_STARTER: Start the lesson from some code to have time to focus on the important things. In this case, the focus will be on the Bubble Sort algorithm and the supporting code helps to visualize it."
  },
  {
    "type": "move-to",
    "target": "script.js",
    "note": "R_ALOUD: Say aloud when switching files."
  },
  {
    "type": "comment",
    "text": "R_ORDER: Build the program in a natural order, writing each piece when needed. Let's practice growing a function from its call."
  },
  {
    "type": "code",
    "text": "↩bubbleSort(array);💾"
  },
  {
    "type": "comment",
    "text": "R_MICROSTEPS: Make the micro-steps meaningful too. Close the brace right after opening it so we don't forget to do it later."
  },
  {
    "type": "code",
    "text": "↩↩function bubbleSort(arr) {⚓3⚓\n}↑►\nconsole.log(arr);⚓2⚓💾"
  },
  {
    "type": "move-to",
    "target": "DEV",
    "note": "R_CHECKPOINT: Move from checkpoint to checkpoint so that the code can be executed at every step."
  },
  {
    "type": "move-to",
    "target": "⚓3⚓",
    "note": "The first two are in the wrong order: swap them, the call first (R_ORDER)"
  },
  {
    "type": "code",
    "text": "↩swap(arr, 0, 1);⚓1⚓"
  },
  {
    "type": "code",
    "text": "▼►↩↩function swap(arr, i, j) {\n}↑►\nconst aux = arr[i];\narr[i] = arr[j];\narr[j] = aux;💾"
  },
  {
    "type": "move-to",
    "target": "DEV",
    "note": "Checkpoint: the console and bars show the array after the swap."
  },
  {
    "type": "comment",
    "text": "R_MATERIAL: Keep helping material in view while the code that needs it is typed. Here the page's bars are the diagram."
  },
  {
    "type": "comment",
    "text": "❓ Predict: after one pass of bubble sort, where does the largest value end up?"
  },
  {
    "type": "comment",
    "text": "R_CUE: End a long pause with a clear cue, such as 'Eyes on the screen, we type again', so that the class looks up before the code resumes."
  },
  {
    "type": "move-to",
    "target": "⚓1⚓",
    "note": "Stage 1: one pass. The swap we called once goes into a loop"
  },
  {
    "type": "comment",
    "text": "Wrap the swap in a loop that compares every pair of neighbors, then give it the neighbors instead of 0 and 1: say 'I delete 0, 1 and type i - 1, i' (R_ALOUD).\n\nR_LOOKALIKE: Give look-alike characters extra time. In arr[i - 1], the digit 1 and the letter l can look the same on a projector: say 'minus one' (R_ALOUD)."
  },
  {
    "type": "code",
    "text": "↑►↩for (let i = 1; i < arr.length; i++) {↩if (arr[i - 1] <⚓7⚓ arr[i]) {↓◄――►←←⌫⌫⌫⌫i - 1, i►⚓5⚓↩}↩}💾"
  },
  {
    "type": "move-to",
    "target": "DEV",
    "note": "Checkpoint: the smallest bar moved to the end, not the largest."
  },
  {
    "type": "comment",
    "text": "❓ What happened?"
  },
  {
    "type": "comment",
    "text": "The fix deletes a character, which the screen shows only for a moment (R_ALOUD): say 'I delete the less-than and type a greater-than'."
  },
  {
    "type": "move-to",
    "target": "⚓7⚓",
    "note": "The fix: > instead of < (R_ALOUD): say 'I delete the less-than and type a greater-than'."
  },
  {
    "type": "code",
    "text": "⌫>💾"
  },
  {
    "type": "move-to",
    "target": "DEV",
    "note": "Checkpoint: the largest bar is now last"
  },
  {
    "type": "move-to",
    "target": "⚓3⚓",
    "note": "Stage 2: repeat passes until nothing is swapped (R_ORDER)"
  },
  {
    "type": "code",
    "text": "↩do {\nvar swapped = false;"
  },
  {
    "type": "comment",
    "text": "Select the loop and press Tab to indent it properly. A selection and an indent are easy to miss (R_ALOUD): say what you select and why."
  },
  {
    "type": "code",
    "text": "↓►⇓⇓⇓⇓―►↩} while (swapped);"
  },
  {
    "type": "move-to",
    "target": "⚓5⚓",
    "note": "Stop the loop"
  },
  {
    "type": "code",
    "text": "↩swapped = true;⚓6⚓💾"
  },
  {
    "type": "move-to",
    "target": "DEV",
    "note": "Checkpoint: the bars are sorted"
  },
  {
    "type": "move-to",
    "target": "⚓6⚓",
    "note": "Stage 3: wait after every swap, and the bars show each one"
  },
  {
    "type": "code",
    "text": "↩await new Promise(resolve => setTimeout(resolve, 300));💾"
  },
  {
    "type": "comment",
    "text": "R_DEBUG: Debug in front of the class. Show where the error appears, read it aloud, and trace it to its line. This is the planned syntax error of R_REHEARSE."
  },
  {
    "type": "move-to",
    "target": "⚓3⚓",
    "note": "The fix: make bubbleSort async"
  },
  {
    "type": "code",
    "text": "◄async 💾"
  },
  {
    "type": "comment",
    "text": "R_IMPROV: Improvise rarely. Small things are OK, like if a  student asks what 300 is, you can demonstrate other frame rates."
  },
  {
    "type": "move-to",
    "target": "DEV",
    "note": "Checkpoint: the bars sort one swap at a time"
  },
  {
    "type": "move-to",
    "target": "⚓2⚓",
    "note": "R_COMMENT: When a removal matters, comment the code out rather than delete it. A deletion is gone in a moment, and many students keep the deleted code; a comment shows the change and leaves everyone with the same program."
  },
  {
    "type": "code",
    "text": "◄// 💾"
  },
  {
    "type": "move-to",
    "target": "DEV",
    "note": "Checkpoint: the same sort, and no array in the console"
  },
  {
    "type": "comment",
    "text": "R_INTERESTING: The bar animation is more interesting than just relying on the console to log the array. It may also make students want to experiment with it by changing colors, speeds, and even more advanced animations like: https://radufromfinland.com/projects/sorting_advanced\n\nR_FEEDBACK: Give every student personal feedback on their follow-along code, ideally the same day. Congratulate those whose code matches the lesson's; give the others the smallest set of corrections that makes their program work.\n\nR_REVIEW: Identify cheating attempts (shared code), find the moments on the timeline that lost many students, revise the plan and the rules (if needed)."
  },
  {
    "type": "comment",
    "text": "Summary:\n\nR_REHEARSE: Plan the order of the code, the talking points, the pauses, the questions, and the debugging moments, and rehearse the plan before class (Tools > Simulator). Mistakes are planned, never accidental. This lesson has two: a < that sorts in reverse (a logic error), and an await without async (a syntax error).\n\nR_SPEED: Consider the students' speed when deciding how much code a lesson holds. Measure how fast they type correct code at the start of the course, for example with the hackeRacer typing race: https://radufromfinland.com/projects/hackeracer\n\nR_EDITOR: Make every editor in the room behave like the teacher's. Before typing, check that every student's editor has suggestions, auto-closing, and the AI assistant off, as the teacher's has. Check again if the settings need to be changed at some point.\n\nR_VISIBILITY: Keep the code that the students need in view at all times. The editor on the left, the page on the right with its console below; a big font, dark text on a light background, and notifications off. Move around and watch the screen from different places to make sure everything can be seen.\n\nR_FIRST: If this is the class's first live-coded lesson, treat it as a rehearsal of the routine rather than as content to be mastered. Say so, and expect a student's first lesson to be the one they follow worst.\n\nR_ROUTINE: Agree with the students on the routine. Type along. A pause is for catching up; The teacher may give additional tasks to those who are ready first.\n\nR_MONITOR: Read the room from among the students: carry the phone and walk. Watch who is still typing and who is stuck. Never touch a student's keyboard; talk them through the fix. Step in yourself only for a technical problem; let students discover the other problems themselves.\n\nR_PASTE: Keep sequences of copy and paste to a minimum or allow enough time for students to reproduce. Consider adding diagrams if needed."
  }
]