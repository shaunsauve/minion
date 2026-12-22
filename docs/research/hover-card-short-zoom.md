# Hover-card short spark zoom (T-CARD-ZOOM-SHORT)

**Asked (operator, 2026-12-22).** *"for all sub-week sparklines can you 'zoom' them in like you do the grok one. make it universal. The only difference would be that there's no consumption indications for the accounts that don't have sub-week windoes"*

**One task.** Read how much a **short** window moved in this span. Done is seeing the move, not a smear on 0–100%. Remaining % is only for a real sub-week quota.

**Canonical behaviour.** `docs/specs/minion-glance.md` Hover (architect amends item 3 short-class `spark()`). This rec is the **layout source** for the zoomed short spark on the hover card: ylab + spark + existing axis + header remaining % when there is a real short window. Week-only last 5 h (Hover item 2 / A236) already zooms; this rec **shares that ylab chrome**, it does not restyle that block except to keep `.shortplot` / `.ylab`.

**Not this rec.** Glance row bars. Dashboard Plan left. E41 tiles. Week `spark()` (stays 0–100%). New colour tokens. Hit-target changes. Electron / `pkill`. T-SCHED-*. A236/A237 rewrite.

**Evidence.** Hover item 2 (zoomed last 5 h); `tray/card.html` `.shortplot` / `.ylab` / last-5-h `show()` (chrome to reuse, not to copy as a second system); E58 / REQUIREMENTS T-CARD-ZOOM-SHORT. Channel: those artefacts, not a live tray recapture.

**The split (do not blur).**

| Kind | Who | Header remaining % | y | Axis | Consumption (pace, now-dot as quota, reset dashes, future third) |
|---|---|---|---|---|---|
| Real short window (`spark()`, period ≤ 1 day, usually `5h`) | Claude, MiniMax, any login with a sub-week window | **Keep** (existing `.pct` + R2 glyph) | Zoom to span `[lo, hi]` % left | Existing **five** labels + future third | **Keep**, clip bands/pace to the plot |
| Week-only last 5 h (`spark.short`) | Grok and any week-only login | **None** (header is `last 5 h` only; `none` when rise is 0 is not a remaining %) | Already zoomed (A236) | `5 h ago` / `now` only | **None** (not a 5h limit) |
| Week `spark()` | every login that has a week meter | Keep % on the **week** header | **0–100%** | Five labels, 24 h + 12 h future | Unchanged |

Zoom is about the **short span**, not about lacking a quota. Grok last 5 h stays the week meter on a 5 h x-axis.

---

## 1. Tokens (reuse only)

Unit system: hover-card tokens already on `tray/card.html` `:root`. **No new token.** No new class except wrapping the existing short `spark()` in the existing `.shortplot` grid.

| Token / chrome | Use |
|---|---|
| `.shortplot` | ylab (hug) \| spark (fill); axis under the spark column (`grid-column: 2`). Already: `max-content minmax(0, 1fr)`, gap 6, `align-items: stretch`, plot `margin-top: 4` |
| `.ylab` | Top = `hi`, bottom = `lo`, 10/10, `--text-2`, tabular-nums, column `space-between` |
| `.spark` | Height 30. Inside `.shortplot`, `margin-top: 0`. Stretch to the remaining column |
| `--text-2` on `--surface` | Ylab and axis |
| `--win-short` / `--win-week` | Short-class line vs week-class line. Last 5 h stays `--win-week` |
| `--band-warn` / `--band-bad` | Clip to `[lo, hi]`; omit if off-plot |
| `--text-2` now-line, `--lvl-*` present-value dot, reset `3 2`, expiry `0.1 3` | Real `spark()` only |
| `.r1` / `.k` / `.pct` | Window name + remaining %. Last 5 h: `.k` is `last 5 h`, no `.pct` |
| `.axis` | Unchanged type: 10/12 `--text-2` |

**Contrast (design-time, from token hex; both themes).** Ylab is 10 px text → 1.4.3 needs **4.5:1**. `--text-2` `#6e6e73` on `--surface` `#ffffff` = **5.07:1**. Dark `#a1a1a6` on `#2a2a2a` = **5.58:1**. Do not mute ylab with extra opacity. Chart marks (1.4.11, 3:1): `--win-short` 4.02 / 3.94 and `--win-week` 6.04 / 4.07 on `--surface` (already the glance spec pair). Bands stay tint, not the only signal: ylab numbers + header % carry the value.

**Page CSS only (not new tokens):** reuse `.shortplot` / `.ylab` as they sit today. Spark SVG may keep its internal viewBox width; the **column** fills. Do not add a second ylab colour.

**Pane.** Card body **300** pt (content ~276 after 12 pad). Glance 720/320 does not resize this window. Ylab hugs left (~one tabular `%` string); spark fills the rest. Horizontal scroll is not allowed (1.4.10). At 320 CSS px equivalent the card is still this width — it is a hover window, not the 720 plugin pane.

---

## 2. Layout tree

One **window block**. Short-class `spark()` and week-only last 5 h share the plot row. They do **not** share the header % or the axis.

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
      - ylab                          # hug left, stretch to spark height
      - spark                         # fill, H = 30
      - axis                          # under spark only (not under ylab)
  - region: reset-copy                # .r2 — real windows with resetsAt only
    sizing: hug
```

**Narrow form (card ~280 wide; 320 CSS px equivalent).** Same tree. Ylab stays one column (do not stack labels above the spark). Spark column `minmax(0, 1fr)` shrinks. Five axis labels may overlap at this width **as they already may** — do not drop `now` or the end tick; do not wrap ylab onto the header. Last 5 h axis stays two labels (`5 h ago` / `now`).

**Week block on the same card.** Not this tree. Week `spark()` stays full-width 0–100%, no ylab, hairline above as today.

---

## 3. Shared ylab chrome (Grok last 5 h already has this)

Copy the **plot** of Hover item 2 / A236 onto every short-class `spark()`. Do not copy last 5 h’s two-label axis or its missing remaining %.

**Y.** From % left in the **drawn past** of that spark (points actually plotted left of now). `lo` = min, `hi` = max. If `hi − lo < 1`, `hi = lo + 1`. Map `hi` to plot top, `lo` to bottom: `y(v) = H − ((v − lo) / (hi − lo)) × H`, `H = 30`. Same whole-number / one-decimal rule as A236 (`81%` / `79%`; `80.4%` / `79.6%` when integers would match).

**Ylab.** Those two strings, left of the spark, top then bottom. Axis labels, not a remaining %.

**Bands.** `--band-warn` (`LV.bad`–`LV.warn`) and `--band-bad` (0–`LV.bad`) only if they intersect `[lo, hi]`; clip. A short window sitting at ~80% left has no yellow/red in view — same as last 5 h.

**Spark fill.** Path `fill: none` (last 5 h already). Do not fill the zoomed area as if it were 0–100.

---

## 4. Real short `spark()` — keep consumption, clip to zoom

These stay. They are why Claude 5h is not Grok last 5 h.

| Piece | Placement | Zoom rule |
|---|---|---|
| Header remaining % | `.r1` trailing `.pct` (`47%` + warn/bad glyph) | Unchanged copy. This is the quota readout; ylab is the axis |
| Even-pace shade | Under the line, window colour ~10% opacity (R11 record; E58 keeps it on **real** short only) | Clip to `[lo, hi]`. Shade from the pace line down to the plot bottom, not to a 0% that is off-plot. Omit if the pace segment is entirely outside `[lo, hi]` |
| Now-line | `--text-2` vertical at two thirds | Full plot height (zoomed y does not move x) |
| Present-value dot | Level colour on the now-line at **current** % left | Map that % through the zoomed `y()`. If current sits outside `[lo, hi]` (should not if lo/hi include now), clamp to the plot edge |
| Future third | Right third empty of measured use | Unchanged x. Future 100% refill line and reset dashes stay |
| Reset dashes | Window colour `3 2`; week reset on a short spark in `--win-week` | Full height of the **zoomed** plot |
| Login expiry | `--lvl-bad` dotted vertical | Unchanged x |
| Time axis | Five labels: start, mid-past, **now**, mid-future, end; `reset` / `expires` when they clear ticks | Under spark column only, so labels still line up with x (not shifted under ylab) |
| Inferred joins | `1.6 3.2` in window colour | Unchanged R6 exception |
| Line 2 | `resets 15:00` · `in 1 h 12 m` | Unchanged; omit when no `resetsAt` |

**Even-pace vs last 5 h.** Pace is a **quota** picture (use 100% by reset). Week-only last 5 h has no 5h quota — do not add pace, now-dot-as-quota, future third, or remaining % there. Architect: R11 withdrew pace from the popup; E58 / this rec put it back **only** on real short windows, clipped. Do not paint pace on the week spark in this task.

---

## 5. ASCII — Claude 5h vs Grok last 5 h

Card ~280 content. Ylab hugs; spark fills. Same `.shortplot` both sides.

**Claude (real 5h) — remaining % on the header, zoomed spark, five-label future-third axis**

```
+--------------------------------------------------------------+
| [icon] Claude                              working           |
|--------------------------------------------------------------|
| 5h                                              [!] 12%      |  <- .r1 + .pct (quota)
|  18%  | *====================| - - - - - - - - - - - - -    |  <- ylab hi | spark
|       |      \               |N  :reset                      |     now at 2/3, dot, dashes
|  11%  |       *==============| - - - - - - - - - - - - -    |  <- ylab lo
|       10:02    11:17   now    12:32           13:47          |  <- axis under spark only
| resets 13:10                                      in 1 h 8 m |
|--------------------------------------------------------------|
| week                                              86%        |  <- NOT zoomed (out of rec)
|       |  (0-100% spark, no ylab)                             |
+--------------------------------------------------------------+
```

**Grok last 5 h — no remaining %; same ylab chrome; two-label axis; no future third**

```
+--------------------------------------------------------------+
| [icon] Grok                                                  |
|--------------------------------------------------------------|
| last 5 h                                                     |  <- .k only; no .pct
|  81%  | ================================================     |  <- same .ylab / .shortplot
|       |                                              \       |     no now-line, no dot, no dashes
|  79%  |                                               *      |
|       5 h ago                                    now         |  <- two labels, no future
|--------------------------------------------------------------|
| week                                              80%        |  <- 0-100%, no ylab
+--------------------------------------------------------------+
```

`none` may still sit on the last-5-h header when `rise` is 0 — that is “no use”, not remaining %.

---

## 6. Component (display)

```
component: hover-short-plot
role: display
states: [default, empty-span, flat-span, warn-in-view, bad-in-view, no-reset]
slots:
  - name: ylab
    content: text          # hi% top, lo% bottom
  - name: spark
    content: custom        # 30-tall line
  - name: axis
    content: text
accessible_name: existing spark aria-label, plus the labelled y range
  # real 5h: "5h over the last 5 hours and the next 2.5 hours; 11% to 18% left; resets at …"
  # last 5 h: keep "no 5-hour limit"; may name "79% to 81% left" (already)
```

**States**

| State | What the operator sees |
|---|---|
| default | Zoomed line fills the 30 pt plot; ylab two distinct % |
| empty-span | Time before first sample stays empty; ylab from points that exist; do not invent 0–100 |
| flat-span | `hi = lo + 1`; ylab still two numbers (pad, then A236 decimal rule if they would round equal) |
| warn/bad in view | Band rects only in the overlap with `[lo, hi]` |
| no-reset | No dashed reset; MiniMax line 2 omitted as today |
| last 5 h, rise 0 | Header `none`; do not add a fake % |

Not interactive. Card remains hover / keyboard-focus on the **glance row** (R8). Ylab is not a control. Hit targets unchanged (2.5.8 N/A here). 1.4.13 already: Esc, leave, click dismiss the card.

**Reduced motion.** Card fade already none (R10). Spark has no motion in this rec.

---

## 7. Copy

No new strings except ylab `%` (existing A236 format). Header names stay `5h` / `last 5 h` / `week`. Do not write “zoomed”, “5h limit”, or “quota” on last 5 h. Aria range is numbers + “left”, not a new sentence on the card.

---

## 8. A11y (design-time)

| Criterion | Verdict |
|---|---|
| 1.1.1 | Pass — spark already `role="img"`; add the labelled y range to the existing aria-label |
| 1.3.1 | Pass — ylab is text next to the plot, not colour alone |
| 1.4.1 | Pass — remaining % and ylab numbers; level glyph on `.pct`; bands never the only signal |
| 1.4.3 | Pass — ylab `--text-2` on `--surface` 5.07 / 5.58 |
| 1.4.10 | Pass — card ~280; ylab hugs; spark fills; no 2-D scroll |
| 1.4.11 | Pass — existing window colours ≥ 3:1 on `--surface` |
| 1.4.13 | Not evaluated as new — card dismiss path unchanged |
| 2.1.1 / R8 | Pass — card still from row focus; ylab not a target |
| 2.5.8 | N/A — no new control |
| 2.4.6 | Pass — `5h` vs `last 5 h` still distinct; % only on the real window |

Rendered contrast and what VoiceOver announces are perceptual, not this rec.

---

## 9. Handoff (architect → QA → coder)

**Architect** shares this into Hover item 3: short-class `spark()` uses `.shortplot` / `.ylab` / A236 y; keeps remaining %, now-line, present-value, future third, reset dashes, five-label axis; clips bands and even-pace to `[lo, hi]`. Item 2 unchanged except “share ylab chrome”. Week spark stays 0–100%.

**Coder** wraps short-class `spark()` output in existing `.shortplot` + `.ylab`; map y from `[lo, hi]`; put `axisOf` in column 2. Do not route last 5 h through `spark()`. Do not retouch glance / dashboard / E41. Do not add remaining % to last 5 h.

**Out of this rec to invent:** new tokens, a second ylab style, stacking ylab above the spark, zooming the week spark.

**Open for architect (not a designer fork):** whether even-pace shade, withdrawn in R11, is restored on real 5h only (E58 says yes, clipped). Layout above assumes it is clipped when present.
