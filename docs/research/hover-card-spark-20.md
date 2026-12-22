# Hover-card short spark: 20% y bands (T-CARD-SPARK20 / E71)

**Asked (operator, 2026-12-22).** *"I'd like the subwindow sparklines to show segments of 20%. So from 0-20 or 20-40 if the trend for that period fit in there, or if it spans greater or across those, then 20-60 or 0-40 or whatever. Basically standardizing on the 20% increments, however many necessary to fit. So the labels on the left will just show an increment of 20"*

**One task.** Read how much a **short** window moved, on the same 20% grid glance already ticks (R4). Done is seeing the move **and** which 20% band(s) it lives in — not a smear on 0–100%, and not E58’s sample min/max (`81%` / `79%`) that fills the plot with a 2-point wiggle and looks like a remaining-quota pair.

**Canonical behaviour.** `docs/specs/minion-glance.md` Hover (architect amends item 2 Y + item 3 Y). This rec is the **layout source** for ylab + y-range on both sub-week painters. Do not rewrite `docs/research/hover-card-short-zoom.md` as if min/max never shipped; that rec still owns the consumption split, `.shortplot` chrome, and real-5h future third. This rec **replaces only** how `lo` / `hi` and ylab strings are chosen.

**Not this rec.** Glance row bars. Dashboard Plan left. E41 tiles. Week `spark()` (stays 0–100%, no ylab). Remaining % on last 5 h. New colour tokens. Growing H so six ticks fit (Proposed). T-SCHED-*. Rewriting A236 / A299 as if min/max never shipped.

**Evidence.** E71; REQUIREMENTS T-CARD-SPARK20; glance R4 (20% tick on the bar); Hover item 2 / item 3 as shipped (E58 min/max zoom); `tray/card.html` `.shortplot` / `.ylab` (10/10, `--text-2`); both painters already wrap short y in that chrome. Channel: those artefacts, not a live tray recapture.

**The split (unchanged from the zoom rec).**

| Kind | Who | Header remaining % | y | Axis | Consumption |
|---|---|---|---|---|---|
| Real short window (`spark()`, period ≤ 1 day, usually `5h`) | Claude, MiniMax, any login with a sub-week window | **Keep** | Snap to 20% bands (this rec) | Existing **five** labels + future third | **Keep**, clip bands/pace to snapped `[lo, hi]` |
| Week-only last 5 h (`spark.short`) | Grok and any week-only login | **None** (`last 5 h`; `none` when rise is 0 is not remaining %) | Same snap | `5 h ago` / `now` only | **None** |
| Week `spark()` | every login that has a week meter | Keep % on the week header | **0–100%** | Five labels | Unchanged, no ylab |

---

## Decision (locked here)

**Band edges, value on 20 / 40 / … — closed at the floor.** A value that sits on a grid line belongs to the band that **starts** there, except 100% which belongs to 80–100 (there is no 100–120). The snapped range is a closed interval `[lo, hi]` on the union of those bands.

**Ticks — every 20% in the snapped range when they fit; else ends plus middle.** Two or three labels of 10 px line-height fit in H = 30 (three sit flush). Four or more (0–80, 20–100, 0–100) overflow. Do not grow H. 0–100 would need six ticks × 10 px = 60, which is twice the plot; Proposed already names “growing H so six ticks fit.”

**H = 30.** No WCAG reason to grow: 1.4.3 is the token pair (already ≥4.5:1); packing extra ticks would overlap, not fail contrast. Growing the plot does not buy a future-third collision (that is x), and it is out of this rec.

---

## 1. Tokens (reuse only)

Unit system: hover-card tokens already on `tray/card.html` `:root`. **No new token.** No new class. No new strings except `%` ticks (`20%` not `20`).

| Token / chrome | Use |
|---|---|
| `.shortplot` | ylab (hug) \| spark (fill); axis under the spark column (`grid-column: 2`). Gap 6, `align-items: stretch`, plot `margin-top: 4` |
| `.ylab` | 10/10, `--text-2`, tabular-nums, column `space-between`. **N** `%` ticks, high at top. Not two sample min/max |
| `.spark` | Height **30**. Inside `.shortplot`, `margin-top: 0` |
| `--text-2` on `--surface` | Ylab and axis |
| `--win-short` / `--win-week` | Short-class line vs week-class / last 5 h |
| `--band-warn` / `--band-bad` | Clip to snapped `[lo, hi]`; omit if off-plot |
| `.r1` / `.k` / `.pct` | Unchanged consumption split |
| `.axis` | Unchanged |

**Contrast (design-time, token hex, both themes).** Ylab is 10 px text → 1.4.3 needs **4.5:1**. `--text-2` `#6e6e73` on `--surface` `#ffffff` = **5.07:1**. Dark `#a1a1a6` on `#2a2a2a` = **5.58:1**. Do not mute ylab. Chart marks (1.4.11, 3:1): existing `--win-short` / `--win-week` on `--surface`. Bands stay tint; ylab + header % carry the value.

**Pane.** Card body **300** pt. Ylab hugs (~`100%` tabular). Spark fills. No 2-D scroll (1.4.10). Glance 720/320 does not resize this window.

---

## 2. Layout tree

Same tree as the zoom rec. H stays 30. Ylab may hold two **or three** ticks.

```
layout: hover-short-block
direction: vertical
sizing: fill (card content ~276)
children:
  - region: block-header              # .r1
    sizing: hug
    direction: horizontal
    children:
      - name                          # hug: "5h" | "last 5 h"
      - remaining                     # hug trailing .pct — real short only
  - region: plot                      # .shortplot
    sizing: hug (height 30 + axis)
    direction: horizontal
    children:
      - ylab                          # hug left, stretch to spark height; 2 or 3 ticks
      - spark                         # fill, H = 30
      - axis                          # under spark only (not under ylab)
  - region: reset-copy                # .r2 — real windows with resetsAt only
    sizing: hug
```

**Narrow form.** Same tree. Ylab stays one column. Do not stack ticks above the spark. Three `100%`-width strings still hug.

**Week block on the same card.** Not this tree. Week `spark()` stays full-width 0–100%, no ylab.

---

## 3. Snap (both painters)

% left in the **drawn past** (and present `left` on real 5h, so the now-dot stays in range). Clamp each value to 0–100. Empty segs and no present `left`: keep 0–100, no ylab (week-class already; short with no points same as today).

```
lo = 20 × floor(min / 20)
hi = 20 × ceil(max / 20)
if lo = hi:
  if lo = 100: lo = 80          # 100 sits on the last band’s ceiling
  else:        hi = lo + 20     # value on a floor belongs to [floor, floor+20]
```

Always at least one band in `{0,20,40,60,80,100}`. Map `y(v) = H − ((v − lo) / (hi − lo)) × H`, `H = 30`.

**On-grid examples (closed at the floor).**

| Span (sample % left) | Snapped `[lo, hi]` | Why |
|---|---|---|
| 81 only (flat) | 80–100 | Floor band; not E58’s 1-point pad |
| 80 only | 80–100 | 80 is the floor of 80–100, not the ceiling of 60–80 |
| 0 only | 0–20 | Degenerate 0–0 grows one band up |
| 100 only | 80–100 | No 100–120 |
| 20 only | 20–40 | Closed at the floor |
| 20 and 40 | 20–40 | `ceil(40/20)×20 = 40`; 40 is this band’s hi, not 40–60 |
| 20 and 40.1 | 20–60 | Crosses the 40 line |
| 19.9 and 20 | 0–20 | 20 is this band’s hi |
| 12 and 18 | 0–20 | Fits one band |
| 22 and 38 | 20–40 | |
| 22 and 58 | 20–60 | Cross-band |
| 5 and 95 | 0–100 | Full union |

**Bands.** `--band-warn` (`LV.bad`–`LV.warn`) and `--band-bad` (0–`LV.bad`) only if they intersect snapped `[lo, hi]`; clip. A short window in 80–100 has no yellow/red in view.

**Spark fill.** Path `fill: none`. Do not fill the snapped area as if it were 0–100.

**Aria.** Name the **snapped** range (`80% to 100% left`), not sample min/max. Last 5 h keeps “no 5-hour limit”.

---

## 4. Ylab ticks

Ticks are the 20% grid from `lo` to `hi` inclusive: `lo, lo+20, …, hi`. Each string is `{n}%` (`0%`, `20%`, … `100%`). Whole numbers only — the grid is integers; drop E58’s one-decimal min/max rule.

**How many to draw**

| Tick count if every 20% | Example range | Draw | Why |
|---|---|---|---|
| 2 | 0–20, 20–40, 80–100 | **Both** | 10+10 ≤ 30 |
| 3 | 0–40, 20–60, 60–100 | **All three** | 10×3 = 30, flush under `space-between` |
| 4+ | 0–80 (5), 20–100 (5), 0–100 (6) | **Ends plus middle** | 4×10 = 40 > 30 |

**Ends plus middle (only when every-20% would overflow).** Three labels: `hi%` top, one interior 20% tick, `lo%` bottom. Interior = the 20% multiple nearest the midpoint `(lo+hi)/2`. Tie (midpoint exactly on `n+10`): **floor** — pick the lower tick. So 0–100 (mid 50, 40 and 60 tie) → `100%` / `40%` / `0%`. 0–80 (mid 40) → `80%` / `40%` / `0%`. 20–100 (mid 60) → `100%` / `60%` / `20%`.

Do not use 50% — it is not a 20% increment. Do not shrink line-height. Do not grow H.

`.ylab` stays `justify-content: space-between` with two or three child spans, high first. Three ticks in 30 pt sit 0–10 / 10–20 / 20–30, so the middle label is the plot mid — which is the mapped y of the middle 20% when the range is two equal bands (20–60 → 40% at mid). On ends-plus-middle for 0–100, 40% is not plot-mid; that is the cost of not growing H, and it is preferred to overlapping six labels.

---

## 5. Real short `spark()` — keep consumption, clip to snap

Unchanged from the zoom rec, with `[lo, hi]` now snapped:

| Piece | Zoom / snap rule |
|---|---|
| Header remaining % | Unchanged copy. Quota readout; ylab is the axis |
| Even-pace shade | Clip to snapped `[lo, hi]`. Omit if the pace segment is entirely outside |
| Now-line | Full plot height |
| Present-value dot | Map current % through snapped `y()`; clamp to plot edge if needed |
| Future third / reset dashes / login expiry / five-label axis | Unchanged x. Axis under spark column only |
| Inferred joins | Unchanged R6 exception |
| Line 2 `resets …` | Unchanged |

Week-only last 5 h: still no pace, now-dot-as-quota, future third, or remaining %.

---

## 6. ASCII

Card ~280 content. Ylab hugs; spark fills. Same `.shortplot` both painters. Week under it stays 0–100, no ylab.

**Claude 5h in 0–20** (samples ~12–18% left). Two ticks. Remaining % on the header. Future third.

```
+--------------------------------------------------------------+
| [icon] Claude                              working           |
|--------------------------------------------------------------|
| 5h                                              [!] 12%      |
|  20%  | *====================| - - - - - - - - - - - - -    |
|       |      \               |N  :reset                      |
|   0%  |       *==============| - - - - - - - - - - - - -    |
|       10:02    11:17   now    12:32           13:47          |
| resets 13:10                                      in 1 h 8 m |
|--------------------------------------------------------------|
| week                                              86%        |
|       |  (0-100% spark, no ylab)                             |
+--------------------------------------------------------------+
```

**Claude 5h spanning 20–60** (samples ~22–58% left). Three ticks, every 20%. Now-line still at two thirds.

```
+--------------------------------------------------------------+
| 5h                                                   38%     |
|  60%  |     *                |                               |
|  40%  |  ====\===============| - - - - - - - - - - - - -    |
|  20%  |       *==============| - - - - - - - - - - - - -    |
|       10:02    11:17   now    12:32           13:47          |
|--------------------------------------------------------------|
| week                                              86%        |
|       |  (0-100% spark, no ylab)                             |
+--------------------------------------------------------------+
```

**Grok last 5 h in 80–100** (samples 81% then 79% left). Two ticks on the floor band, not `81%`/`79%`. No remaining %. Two-label axis. Week 0–100 under it.

```
+--------------------------------------------------------------+
| [icon] Grok                                                  |
|--------------------------------------------------------------|
| last 5 h                                                     |
| 100%  | ================================================     |
|       |                                              \       |
|  80%  |                                               *      |
|       5 h ago                                    now         |
|--------------------------------------------------------------|
| week                                              80%        |
|       |  (0-100% spark, no ylab)                             |
+--------------------------------------------------------------+
```

`none` may still sit on the last-5-h header when `rise` is 0 — that is “no use”, not remaining %.

---

## 7. Component (display)

```
component: hover-short-plot
role: display
states: [default, one-band, two-band, wide-span, empty-span, flat-on-grid, warn-in-view, bad-in-view, no-reset]
slots:
  - name: ylab
    content: text          # 2 or 3 × "{n}%" , high at top
  - name: spark
    content: custom        # 30-tall line
  - name: axis
    content: text
accessible_name: existing spark aria-label, plus the snapped y range
  # real 5h: "…; 20% to 60% left; resets at …"
  # last 5 h: keep "no 5-hour limit"; "80% to 100% left"
```

**States**

| State | What the operator sees |
|---|---|
| one-band | Two ticks (e.g. `20%` / `0%`); line uses part of the 30 pt, not a filled wiggle |
| two-band | Three ticks, every 20% (`60%` / `40%` / `20%`) |
| wide-span | Ends plus middle (`100%` / `40%` / `0%` on 0–100) |
| empty-span | Time before first sample empty; ylab from points that exist |
| flat-on-grid | One band (80 only → 80–100; 0 only → 0–20) |
| warn/bad in view | Band rects only in the overlap with snapped `[lo, hi]` |
| no-reset | No dashed reset; MiniMax line 2 omitted as today |
| last 5 h, rise 0 | Header `none`; do not add a fake % |

Not interactive. Card remains hover / keyboard-focus on the **glance row** (R8). Ylab is not a control. 1.4.13 already: Esc, leave, click dismiss.

**Reduced motion.** Card fade already none (R10). Spark has no motion in this rec.

---

## 8. Copy

No new strings except ylab `{n}%` on the 20% grid. Header names stay `5h` / `last 5 h` / `week`. Do not write “zoomed”, “band”, or “quota” on last 5 h. Aria range is snapped numbers + “left”.

---

## 9. A11y (design-time)

| Criterion | Verdict |
|---|---|
| 1.1.1 | Pass — spark already `role="img"`; aria-label uses the snapped range |
| 1.3.1 | Pass — ylab is text next to the plot, not colour alone |
| 1.4.1 | Pass — remaining % and ylab numbers; level glyph on `.pct`; bands never the only signal |
| 1.4.3 | Pass — ylab `--text-2` on `--surface` 5.07 / 5.58 |
| 1.4.10 | Pass — card ~280; ylab hugs; spark fills |
| 1.4.11 | Pass — existing window colours ≥ 3:1 on `--surface` |
| 1.4.12 | Not evaluated as paragraph text — ticks stay 10/10 in a 30 pt plot; user-increased line-height is not a reason to grow H in this rec |
| 1.4.13 | Not evaluated as new — card dismiss path unchanged |
| 2.1.1 / R8 | Pass — card still from row focus; ylab not a target |
| 2.5.8 | N/A — no new control |
| 2.4.6 | Pass — `5h` vs `last 5 h` still distinct; % only on the real window |

Rendered contrast and what VoiceOver announces are perceptual, not this rec.

---

## 10. Handoff (architect → QA → coder)

**Architect** shares this into Hover item 2 and item 3 Y: both sub-week painters snap `lo`/`hi` as §3 (closed at the floor; always one band; clamp 0–100). Ylab is §4 (every 20% if ≤3 ticks, else ends plus middle; `20%` not `20`; H = 30). Pin **(ao)** as E71 names. Week spark stays 0–100%, no ylab. Do not rewrite A236/A299; supersede their y mapping.

**Coder** same snap helper (or the same two lines) in short-class `spark()` **and** week-only last-5-h `show()`. Replace the two min/max ylab spans with N `{n}%` spans. Keep `.shortplot` / `.ylab`. Do not route last 5 h through `spark()`. Do not add remaining % to last 5 h. Do not retouch glance / dashboard / E41. Do not grow `.spark` height.

**Out of this rec to invent:** new tokens, a second ylab style, 10% bands, snapping the week spark, six ticks on a taller plot.

**Open questions.** None. H does not grow; `docs/DESIGN.md` does not own hover ylab (IAHP console tokens only).
