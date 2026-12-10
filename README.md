# NYC Scavenger Hunt

A browser-based puzzle hunt where each answer unlocks the next question.

**How it's protected:** Stage 1 is public. Every later stage is AES-GCM encrypted, and the only key is the previous stage's answer (PBKDF2-derived, normalized). The answers never ship to the browser, so viewing page source or the network tab reveals nothing ahead of where the player is.

**Answer matching:** case, spaces, punctuation and accents are ignored. `Rainbow Room`, `rainbowroom` and `RAINBOW-room!` are the same answer. Add alternates per stage in the `answers` list.

## Editing the puzzle

The plaintext puzzle lives in `source/puzzles.json`, which is **gitignored** (it contains the answers). Keep it out of the repo.

```bash
node build.mjs          # encrypts source/puzzles.json -> docs/stages.js
cd docs && python3 -m http.server 8000   # play at http://localhost:8000
```

Commit and push `docs/stages.js` after rebuilding. GitHub Pages serves the `docs/` folder.

### Stage format

```json
{
  "question": "Text or HTML shown on the check.",
  "hints": [ ... shown one at a time, in order ... ],
  "answers": ["Primary answer", "Alternate", "Another alternate"]
}
```

### Hint types

| type | fields | effect |
|---|---|---|
| `reveal` | `text` | Adds a new handwritten line under the question |
| `rainbow` | `word`, `colors` | Colors each letter of `word` in sequence (named colors or hex) |
| `replace` | `find`, `html` | Swaps an exact phrase in the question for new HTML. Wrap the part to highlight in `class="altered"`, e.g. `cer<em class="altered">tin can</em>` |

A stage can have several hints; the waiter button gives them out one per click.

### Final puzzle (letter boxes)

A stage with `"kind": "meta"` shows several questions answered in letter boxes, with one box circled per answer. Players copy the circled letters into the final word at the bottom. Only the final word is checked; the individual answers are never stored.

```json
{
  "kind": "meta",
  "question": "Intro text shown above the questions.",
  "hints": [],
  "items": [
    { "question": "First question", "length": 5, "circle": 2 },
    { "question": "Two-word answer", "length": [3, 5], "circle": 3 }
  ],
  "answers": ["Final word"]
}
```

`length` is the number of letters (or a list, one number per word). `circle` is which letter is circled, counting from 1 across the whole answer. The final word's boxes match the first accepted answer's length.

### Developer skip

Set `"devPassword"` in `source/puzzles.json`, rebuild, then open the site with `?dev=<password>` on the end of the URL. A "Dev: skip to final puzzle" button appears. Without the password in the URL, nobody sees it, and the skip only unlocks with the right password.

`intro` is the welcome screen shown before question 1 (first visit and after "Start over"). `finale` sets the screen shown after the last answer.
