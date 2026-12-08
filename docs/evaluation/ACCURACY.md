# Accuracy measurement

This measures how well ScreenWeave finds and names the parts of a screenshot. It uses
**synthetic pages with known answers**, so it is a development tool for comparing versions,
not a real-world benchmark.

## How it works

1. `scripts/accuracy/generate.cjs` builds random but reproducible web pages (seed 218):
   navigation bars, hero sections, sign-in cards, pricing and stat cards, photo + caption rows,
   search bars and wrapped paragraphs. Themes, fonts (sans, serif, mono), sizes, corner radii
   and screen sizes from 390 px phones to 1920 px desktops vary per page. Large screens use
   small text. A fifth of the cards have only a shadow, no border.
2. Every element ScreenWeave should find is tagged in the page (`data-sw="text|button|input|container|image"`).
   Playwright takes the screenshot and reads each tagged element's exact box, text,
   font size, weight and colour from the browser. A wrapped paragraph is one text element.
3. `scripts/accuracy/score.py` runs the real reconstruction on every screenshot and pairs
   predicted and labelled elements one-to-one by box overlap (IoU of at least 0.5, best pairs first).

## Measures

- **Overall F1 (box + type):** an element counts as correct only if its box overlaps a labelled
  element enough **and** the type matches. Precision = correct / predicted, recall = correct / labelled.
- **Found, any type:** share of labelled elements whose box was found, whatever type it got.
- **Mean IoU** and **mean edge error** of found boxes.
- **Text similarity:** character similarity of the read text, button labels and placeholders.
- **Font size error** and **text colour error** for correctly found text.
- **Confusion table:** what each labelled type was predicted as, or missed.

## Baseline (December 2026, before the accuracy work)

60 pages, 618 labelled elements, Python 3.12, CPU only.

60 pages, 618 labelled elements, 753 predicted.

| Measure | Value |
|---|---|
| Overall F1 (box + type) | 0.728 |
| Precision / recall | 0.663 / 0.807 |
| Found, any type (recall) | 0.853 |
| Mean IoU of found boxes | 0.863 |
| Mean edge error (px) | 1.841 |
| Text similarity | 0.939 |
| Font size error (px) | 0.907 |
| Text colour error (0-255) | 7.013 |
| Seconds per page (median) | 0.782 |

| Type | Labelled | Predicted | Precision | Recall | F1 |
|---|---|---|---|---|---|
| text | 345 | 349 | 0.711 | 0.719 | 0.715 |
| button | 116 | 116 | 0.922 | 0.922 | 0.922 |
| input | 69 | 62 | 0.984 | 0.884 | 0.931 |
| container | 74 | 74 | 0.932 | 0.932 | 0.932 |
| image | 14 | 152 | 0.092 | 1.0 | 0.169 |

Rows: labelled type. Columns: what ScreenWeave predicted.

| | text | button | input | container | image | missed |
|---|---|---|---|---|---|---|
| **text** | 248 | 0 | 0 | 0 | 10 | 87 |
| **button** | 4 | 107 | 0 | 5 | 0 | 0 |
| **input** | 0 | 8 | 61 | 0 | 0 | 0 |
| **container** | 0 | 0 | 1 | 69 | 0 | 4 |
| **image** | 0 | 0 | 0 | 0 | 14 | 0 |


The weak spots are clear: wrapped paragraphs and small text on large screens are missed or split
(87 text elements not found), and unread text gets saved as small image crops (138 false images).
Inputs are sometimes named buttons. These map to the accuracy tasks in [PLAN.md](../PLAN.md#next-steps-december-2026).
The raw numbers are in [accuracy/baseline.json](accuracy/baseline.json).

## Progress

Each accuracy task is measured on the same 60 pages. Raw results are in [accuracy/](accuracy/).

| Change | Overall F1 | Text F1 | Image F1 | Found (any type) | Median s/page |
|---|---|---|---|---|---|
| Baseline | 0.728 | 0.715 | 0.169 | 0.853 | 0.78 |
| 2. Full-resolution OCR in strips | 0.871 | 0.809 | 0.933 | 0.924 | 1.06 |
| 3. Paragraphs, split labels, text colour | 0.955 | 0.953 | 0.933 | 0.966 | 1.06 |
| 4. Faint and shadow-only cards, dividers | 0.956 | 0.961 | 0.933 | 0.974 | 1.06 |
| 5. More fonts and weights | 0.956 | 0.961 | 0.933 | 0.974 | 1.01 |
| 6. Smarter naming rules | 0.969 | 0.958 | 0.933 | 0.972 | 1.04 |
| 7. Text placement and spaces | **0.978** | **0.974** | 0.933 | 0.972 | 1.02 |

**2. Small text.** OCR used to shrink every screenshot to 960 px, so small text on large screens
became unreadable and its letters were saved as picture crops. Large screenshots are now read at
full resolution (up to 2000 px wide) in overlapping horizontal strips of about one megapixel each.
Lines read twice in an overlap, or cut by a strip edge, are dropped. Peak memory stays close to
before (459 vs 443 MiB on a 1920 px page plus a 2000 x 2000 image), which matters on the free
512 MB server; one full-resolution pass would need about 950 MiB. Large images take longer
(that stress case went from 2.6 s to 5.5 s). Text colour error rose from 7 to 16 because many more
small, antialiased words are now found; colour estimation for small text is left for task 7.

**3. Paragraphs.** Three changes, measured one at a time:
- *Join wrapped lines* (F1 0.871 → 0.940): lines with the same size and colour, aligned edges,
  line-spaced gaps and a break a browser would make (the next line's first word would not have
  fitted) become one wrapping text block with a measured line height and alignment. Headings
  above subtitles, short menu items and unwrapped sentences stay separate.
- *Split labels read as one line* (→ 0.947): OCR sometimes reads neighbouring labels, such as nav
  links or two buttons, as one line. A line is split where its letters have a gap wider than the
  text is tall, or a smaller gap where the background changes (separate buttons); each part is
  read again. Commas and word spaces never split.
- *Text colour from glyph cores* (→ 0.955, colour error 14.9 → 5.4): small text has many
  blended edge pixels, so the most common ink colour was unreliable, which also stopped lines
  from being joined. Only the strongest-contrast pixels are used now.

Still missed: labels closer together than their own height on the same background, and spaces
the OCR model drops ("collaboratingtoday").

**4. Faint cards and dividers.** Edge detection misses cards whose fill is only slightly
different from the page, and cards with no border and only a soft shadow. A second pass marks every
pixel that differs from the page colour by more than 3 levels (the page colour now comes from the
image's outer edge, because a large card can cover more of the image than the page does). A region
whose outline differs from the page all the way round and fits a rounded rectangle becomes a card.
Thin flat-colour rules at least 60 px long become dividers (boxes 1-3 px tall); edges of other
shapes, lines that meet at their ends (an outline) and streaks inside photos are excluded. This set has
only four such cards and no dividers, so the overall change is small (container recall 0.932 → 0.946,
any-type recall 0.966 → 0.974); unit tests cover shadow-only cards, faint fills and dividers. Three
faint chips are now found but named inputs, which task 6 addresses.

**5. Fonts.** Font matching now covers Arial, Times and Courier (regular and bold) plus six web fonts
bundled under `backend/fonts` (SIL Open Font License): Inter, Roboto, Open Sans, Montserrat and Poppins
in weights 400-700, and Lato in 400 and 700. Text is compared in greyscale at its own size, because
antialiasing carries most of the stroke and shape information in small text; size is estimated from
how each font's text scales instead of trying every size. Exports load the web fonts from Google Fonts.

A second set of 60 pages (`FONTS=web`, same seed) uses the web fonts and medium/semibold weights.
Family and weight are judged on correctly found text lines of four or more characters:

| Set | Measure | Before | After |
|---|---|---|---|
| Web-font pages | Font family correct | 0.144 | **0.433** |
| | Font weight correct | 0.648 | **0.737** |
| | Font size error (px) | 1.452 | **0.755** |
| Original pages (system fonts) | Font family correct | **0.782** | 0.564 |
| | Font weight correct | **0.854** | 0.825 |
| | Font size error (px) | 0.730 | **0.548** |

The honest summary: sizes got much better everywhere, and web fonts can now be recognised at all,
but with nine similar sans-serif families to choose from, small text is often mistaken for a
neighbour. On system-font pages the family is right less often than before, because Arial can now be
mistaken for Roboto or Open Sans. A small preference for system fonts and for regular/bold (a web font
or a medium/semibold weight must be 8% closer to win) limits this. Large text is reliable: unit tests
check Poppins semibold, Montserrat bold and Inter regular at 40 px. Detection scores are unchanged.

**6. Naming rules.** Buttons, inputs and tags are now told apart by contrast with what surrounds the box
(the page or the card it sits on) instead of absolute lightness, so dark themes follow the same rules:
a quiet fill close to its surroundings with a left-aligned label is an input; a loud fill or a centred
label is a button; a small pill with a quiet fill and no border is a tag (a plain box with its own text).
Three or more boxes with the same size and fill vote on one shared type, so a form's inputs agree.

| Set | Button F1 | Input F1 | Container F1 | Overall F1 |
|---|---|---|---|---|
| Original pages | 0.963 → **0.996** | 0.917 → **0.986** | 0.966 → **0.973** | 0.956 → **0.969** |
| Web-font pages | 0.946 → **0.986** | 0.830 → **0.954** | 0.877 → **0.897** | 0.913 → **0.938** |

All eight dark-theme inputs that were named buttons are now inputs.

**7. Render, compare and correct.** With `--render`, the scorer now renders every export in the browser
and compares it with the screenshot: overall pixel error, and for each found text line how far the drawn
letters are from the original letters (position and size).

The free server has no browser, so the correction itself uses the matched font's metrics instead of a
render loop. CSS places a line box, not letters: the letters sit below its top by the font's ascent minus
the glyph height, and the side bearing shifts them right. Each text box is now the font's content area,
placed so the letters land exactly on the measured ink, with a matching line height. Second, the OCR
model drops spaces ("Inviteyourteam"); when a line shows more word gaps than its text has spaces, each word
is read again separately and joined with spaces (kept only if the letters agree with the first reading).

| Measure (original pages) | Before | After |
|---|---|---|
| Rendered text offset from original (px) | 2.31 | **0.62** |
| Rendered text size difference (px) | 1.68 | **0.96** |
| Rendered page pixel error (0-255) | 3.53 | **2.37** |
| Text similarity | 0.992 | **0.996** |
| Overall F1 | 0.969 | **0.978** |

Two variants were measured and rejected: tuning the font size to each word's width (pixel error 2.67,
worse, because a near-miss font then also gets a wrong size), and computing metrics at 100 px and scaling
(letter offset 0.70 px instead of 0.62, because browsers round small text per size).


## Semantic markup (code output 1)

Each text box was exported as a positioned `<div>`. Exports now choose a tag for it: `h1`-`h3` for
headings (short, wordy text clearly larger or bolder than body text; `h1` only for one stand-out
title), `p` for sentences and wrapping text, `a` for menu links (three or more short labels on one line
with even gaps, wrapped in `<nav><ul><li>`), and `<ul><li>` for rows or columns of three or more matching
cards. Wrappers use `display: contents`, so positions are unchanged (rendered pixel error stays 2.37).
Images get their text as `alt`. The editor's **Role in the code** setting overrides the guess.

The set's pages now label each text with its intended tag (`data-tag`):

| Measure | Before | After |
|---|---|---|
| Text tag correct (h1-h3, p, a, div) | 0.42 (all `div`) | **0.80** |
| Headings precision / recall | 0 / 0 | **0.84 / 0.90** |
| Overall F1 (box + type) | 0.978 | 0.978 |

## Reproduce

From the repository root, with the OCR environment active and Playwright installed:

```bash
npm --prefix frontend install --no-save --package-lock=false playwright
node scripts/accuracy/generate.cjs "$PWD/frontend/node_modules/playwright" 60
python scripts/accuracy/score.py --label current
# also render the exports and compare pixels:
python scripts/accuracy/score.py --label current --render "$PWD/frontend/node_modules/playwright"
# after a change:
python scripts/accuracy/score.py --label after --compare reports/accuracy/current.json
# font set:
FONTS=web node scripts/accuracy/generate.cjs "$PWD/frontend/node_modules/playwright" 60 218 reports/accuracy/fonts-dataset
python scripts/accuracy/score.py --dataset reports/accuracy/fonts-dataset --label fonts
```

Set `PW_CHANNEL=chrome` to use Chrome instead of Edge. Fonts differ slightly between operating
systems, so compare versions on the same machine. Output goes to `reports/accuracy/` (not committed).
