# Backlog — requested 2026-12-04

Starting point: production (`origin/main`, a5eeea6). On 2026-12-04 the `export` branch was reset to it, discarding 25 unpushed commits with no backup.

## Status — 2026-12-06

All work is on the local `export` branch, committed, **not pushed** (nothing is in production yet).

| # | Item | Status | Commit |
|---|------|--------|--------|
| 1 | Gesture pan: two-finger scroll pans, pinch / Ctrl+scroll zooms | Done | f507f7e |
| 2 | Ctrl+C / V / X / Y, undo/redo, Ctrl+A, Ctrl+D | Done | ed7f42c |
| 3 | Mobile accessible (phones and tablets) | Done; see the note below | last commit of the day |
| 4 | Logo (sketched cherry-blossom mark, favicon, Apple icon) and name "Sketch-AI" (was "Akriti") | Done; **confirm you have the rights to the flower image** | b23381e, later |
| 5 | Link preview image + Open Graph / Twitter tags | Done; set `NEXT_PUBLIC_SITE_URL` to the production address when deploying | fa6f700 |
| 6 | Website analytics: Vercel Analytics (no cookies) | Done; **turn on Analytics in the Vercel project dashboard** | see git log |
| 7 | Alignment: page layout at all widths, stages laid out in columns, snapping guides, align/distribute bar | Done | 6c859f8, 45d6c50 |
| 8 | Lines background (square grid) | Done | f507f7e |
| 9 | Dark theme | Built (32c6f3c), then dropped on 2026-12-06 at your request: one calm light theme only | — |
| 10 | Breakscale-style connections; notes and sections | Done | f507f7e, b0a3041 |

### Tests

- `npm run check`: unit checks, including editing, layout, align and notes.
- `npm run check:e2e`: browser checks, needing the dev server on :3000. Runs templates, lab, canvas-feel, theme and mobile, plus the layout audit across 6 widths.

### Since then (2026-12-06, branch `layout-wsq`)

- Layout after well-structured-queries: full-width app bar, live numbers in a slim top bar, the canvas as one full-width card with a breadcrumb, control pill and step bar; the guide folds into the step bar; part settings float on the right while a part is selected.
- Calm redesign (ui-ux-pro-max, after breakscale.tech and well-structured-queries): 1px soft edges, warm sand surfaces, Inter + JetBrains Mono, one coral accent; handwriting only for canvas notes.
- Part cards: pastel windows in each part's own hue (title bar with window dots, ruled body, sticker icon).
- Opening zoom never below 75% on wide screens, so card text stays readable.
- One light theme only: the dark theme, theme toggle and background options were removed.

### Next session

1. Review the branch (a whole-branch code review), then push and open a PR to `main` when you're happy.
2. Optional polish:
   - Section colours could also tint the parts inside.
   - Notes could get a font-size option.
   - The phone tab row could get a menu instead of scrolling.

### Untracked files to keep out of commits

`Hori Icon •.jpeg`, `Zero_Sets no TikTok.jpeg`, `_.jpeg`, the math-bold-named jpeg, `media/aisd-promo.mp4`, `scripts/_dbg.mts`.

## Original requests

| # | Item | Notes |
|---|------|-------|
| 1 | **Gesture pan:** two-finger scroll pans, pinch / Ctrl+scroll zooms, Shift+drag selects | React Flow: `panOnScroll`, `panOnScrollMode="free"`, `zoomOnScroll={false}`, `zoomOnPinch`. Update the canvas hints. |
| 2 | **Ctrl+C / V / X / Y** (copy, paste, cut, redo; plus undo) | Copy, cut and paste the selected parts with their wires, and undo/redo history. |
| 3 | **Mobile accessible** | Phone layout for the canvas, panels and top bar. |
| 4 | **Logo** | Source image `Zero_Sets no TikTok.jpeg` in the repo root. It may be another artist's work: confirm the rights first. |
| 5 | **Link preview image** | Open Graph / Twitter card image and meta tags. |
| 6 | **Website analytics** | Choose a provider; a privacy-friendly or self-hosted one fits a site that uploads nothing. |
| 7 | **Alignment** | Page layout polish, plus align/distribute and smart guides for parts on the canvas. |
| 8 | **Lines background** | A faint square grid as the default canvas, as on breakscale. |
| 9 | **A proper dark theme** | The whole app, not only the canvas colour. |
| 10 | **Notes and draw sections like breakscale, and its arrow connections** | Straight connections with flowing dots, arrowheads and rate labels; plain handwritten notes; labelled sections. |

## Lessons
- Reference: https://breakscale.tech/?example=single-server. Borrow the design language only, never its name, icons, copy or code.
- A scaling entrance animation on parts makes React Flow measure handles mid-animation, which bends connections. Fade only.
- Columns need about 400px so connections show their arrows and dots (`src/engine/layout.ts`, `COLUMN`).
- New React Flow nodes are hidden until measured, so focusing a text box inside one needs retries over a few frames.
- `fitView` padding must come from the measured panels (`freeArea()` in Designer.tsx); fixed desktop margins push parts off-screen on phones.
- Excalidraw (if used again) measures text before its lazy fonts load and clips it; it also needs focus handling, a debounced save and self-hosted fonts.
