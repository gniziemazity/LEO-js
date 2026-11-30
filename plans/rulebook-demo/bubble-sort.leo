[
  {
    "type": "comment",
    "text": "The rulebook in LEO form: a short lesson on bubble sort that applies all 21 rules of the live-coding rulebook, each in a note at the moment it applies, with the identifier the paper uses. The rules for planning a lesson and for starting one are gathered in the last note.\n\nR_STARTER: Start the lesson from some code, and hand out what the lesson is not about. The starting code (bubble-sort_start) is a fixed array in script.js, the same on every screen, and a page whose own script draws it as ten bars and redraws them ten times a second. Say it once: the bars always show the array. The lesson types only into script.js, below the array, and never needs to look at the drawing code."
  },
  {
    "type": "comment",
    "text": "R_ALOUD: Say aloud what the screen does not show. A file switch is one: name the file as you switch to it."
  },
  {
    "type": "move-to",
    "target": "script.js",
    "note": "Say it: we switch to script.js, where the array is ready"
  },
  {
    "type": "comment",
    "text": "R_ORDER: Build the program in the order in which a programmer builds it, writing each piece when it is needed. A function grows from its call: first the call, where the array is ready; then a stub that only logs; then the body, in stages that can each be run."
  },
  {
    "type": "comment",
    "text": "❓ Should bubbleSort return a sorted copy, or sort the array it is given?"
  },
  {
    "type": "code",
    "text": "↩bubbleSort(array);💾"
  },
  {
    "type": "comment",
    "text": "R_MICROSTEPS: Make the micro-steps meaningful too. Close the brace right after opening it, move back inside, and say why: nothing is left to close later, and unbalanced brackets are among the most frequent mistakes of novices."
  },
  {
    "type": "code",
    "text": "↩↩function bubbleSort(arr) {⚓3⚓\n}↑►\nconsole.log(arr);⚓2⚓💾"
  },
  {
    "type": "comment",
    "text": "R_CHECKPOINT: Move from checkpoint to checkpoint. Every short burst of code ends in something that runs: switch to the browser, reload, and look."
  },
  {
    "type": "move-to",
    "target": "DEV",
    "note": "Checkpoint: the bars are as they started, and the array is in the console. Anything red?"
  },
  {
    "type": "move-to",
    "target": "⚓2⚓",
    "note": "The first two are in the wrong order: swap them, the call first (R_ORDER)"
  },
  {
    "type": "code",
    "text": "↑►↩swap(arr, 0, 1);⚓1⚓"
  },
  {
    "type": "code",
    "text": "▼►↩↩function swap(arr, i, j) {\n}↑►\nconst aux = arr[i];\narr[i] = arr[j];\narr[j] = aux;💾"
  },
  {
    "type": "move-to",
    "target": "DEV",
    "note": "Checkpoint: we swap the first two because they are not in the right order. The second item should be the biggest in the list"
  },
  {
    "type": "comment",
    "text": "R_MATERIAL: Keep helping material in view while the code that needs it is typed. Pin the interactive demo on the right, where it covers neither the code nor the page, and step through it as the code grows."
  },
  {
    "type": "comment",
    "text": "🌐 https://visualgo.net/en/sorting",
    "pin": true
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
    "text": "Wrap the swap in a loop that compares every pair of neighbors, then give it the neighbors instead of 0 and 1: say 'I delete 0, 1 and type i - 1, i' (R_ALOUD). Wrapping existing code is the one place where a brace cannot be closed first (R_MICROSTEPS). The comparison is typed as < on purpose: the planned logic error of R_REHEARSE (in the last note)."
  },
  {
    "type": "comment",
    "text": "R_LOOKALIKE: Give look-alike characters extra time, and use a font that tells them apart. In arr[i - 1], the digit 1 and the letter l can look the same on a projector: say 'minus one'."
  },
  {
    "type": "code",
    "text": "◄for (let i = 1; i < arr.length; i++) {↩if (arr[i - 1] <⚓7⚓ arr[i]) {↩►⌫⌫⌫⌫⌫⌫i - 1, i);⚓5⚓↩}↩}💾"
  },
  {
    "type": "move-to",
    "target": "DEV",
    "note": "Checkpoint: the smallest bar moved to the end, not the largest. The pass sorts in reverse"
  },
  {
    "type": "comment",
    "text": "❓ We predicted that the largest value would end up last. Which line sends the smallest there instead?"
  },
  {
    "type": "comment",
    "text": "The fix deletes a character, which the screen shows only for a moment (R_ALOUD): say 'I delete the less-than and type a greater-than'."
  },
  {
    "type": "move-to",
    "target": "⚓7⚓",
    "note": "The fix: > instead of <"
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
    "note": "Stage 2: repeat passes until nothing is swapped"
  },
  {
    "type": "comment",
    "text": "Declare swapped only now, when it is needed (R_ORDER)."
  },
  {
    "type": "code",
    "text": "↩let swapped;\ndo {\nswapped = false;"
  },
  {
    "type": "comment",
    "text": "Select the loop and press Tab to move it inside the do, then close the do. A selection and an indent are easy to miss (R_ALOUD): say what you select and why."
  },
  {
    "type": "code",
    "text": "↓►⇓⇓⇓⇓―►↩} while (swapped);"
  },
  {
    "type": "move-to",
    "target": "⚓5⚓"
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
    "type": "comment",
    "text": "R_IMPROV: Improvise rarely. If a student asks for descending order, repeat the question aloud so that everyone hears it. The answer is a one-character change that we have just seen: tell the class they need not type along, change > back to <, run it, undo it, and resume the plan. A bigger question waits for the end."
  },
  {
    "type": "move-to",
    "target": "⚓6⚓",
    "note": "Stage 3: wait after every swap, and the bars show each one"
  },
  {
    "type": "code",
    "text": "↩await new Promise((resolve) => setTimeout(resolve, 300));💾"
  },
  {
    "type": "comment",
    "text": "R_DEBUG: Debug in front of the class as soon as there is something to run. Show where the error appears, read it aloud, and trace it to its line. This is the planned syntax error of R_REHEARSE."
  },
  {
    "type": "move-to",
    "target": "DEV",
    "note": "Planned mistake: the bars are gone. Read the console aloud: await is only valid in async functions, and then array is not defined, again and again, because the error stopped the whole file, the array included"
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
    "type": "move-to",
    "target": "DEV",
    "note": "Checkpoint: the bars sort one swap at a time, beside the pinned demo"
  },
  {
    "type": "comment",
    "text": "R_COMMENT: When a removal matters, comment the code out rather than delete it. A deletion is gone in a moment, and many students keep the deleted code; a comment shows the change and leaves everyone with the same program."
  },
  {
    "type": "move-to",
    "target": "⚓2⚓",
    "note": "The log has done its job: comment it out"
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
    "text": "Assignment (R_INTERESTING, in the last note): color the two bars being compared, and add a slider for the speed. Collect every student's code before they leave."
  },
  {
    "type": "comment",
    "text": "R_FEEDBACK: Give every student personal feedback on their code, ideally the same day. Congratulate those whose code matches the lesson's; give the others the smallest set of corrections that makes their program work, so that they can finish the project. Feedback should reach the teacher too: invite a colleague, or record the lesson."
  },
  {
    "type": "comment",
    "text": "R_REVIEW: Read the lesson before the students. Before writing the feedback, remove the copies, find the moments on the timeline that lost many students, check them against causes on the teacher's side of the screen, and revise the plan there rather than correct the students."
  },
  {
    "type": "comment",
    "text": "The rules for planning a lesson and for starting one, gathered here so that the lesson itself starts with the code.\n\nR_REHEARSE: Plan the order of the code, the talking points, the pauses, the questions, and the debugging moments, and rehearse the plan before class (Tools > Simulator). Mistakes are planned, never accidental. This lesson has two: a < that sorts in reverse (a logic error), and an await without async (a syntax error).\n\nR_SPEED: Consider the students' speed when deciding how much code a lesson holds. Measure how fast they type correct code at the start of the course, for example with the hackeRacer typing race. This lesson types about 420 key presses: about 5 minutes of typing at 80 correct keystrokes a minute, before any pause.\n\nR_INTERESTING: Code projects that interest the students, simple enough for a working version to be built in class and completed at home. Here: a sorting visualizer. At home, the students color the two bars being compared and add a slider for the speed.\n\nR_EDITOR: Make every editor in the room behave like the teacher's. Before typing, check that every student's editor has suggestions, auto-closing, and the AI assistant off, as the teacher's has. Check again whenever the settings are meant to change.\n\nR_VIEW: Keep the code that the students need in view at all times. The editor on the left, the page on the right with its console below; a big font, dark text on a light background, and notifications off. Ask the back row whether they can read the code.\n\nR_FIRST: If this is the class's first live-coded lesson, treat it as a rehearsal of the routine rather than as content to be mastered. Say so, and expect a student's first lesson to be the one they follow worst.\n\nR_ROUTINE: Agree with the students on the routine. Type along. A pause is for catching up; whoever is up to date predicts the next step, or writes it before the teacher does. When behind, repair rather than copy, and never pass code around. Questions go to everyone: a show of hands, or cards marked A to D.\n\nR_MONITOR: Read the room from among the students: carry the phone and walk. Watch who is still typing and who is stuck. Never touch a student's keyboard; talk them through the fix. Step in yourself only for a technical problem.\n\nR_PASTE: Keep sequences of copy and paste out of the follow-along: generate the repeated code, hand it out, or say that following that part is optional. Here the page's own code draws the ten bars from the array, so nothing is pasted."
  }
]
