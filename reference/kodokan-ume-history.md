# 弘道館 梅: bloom history from its news posts

Collected 2026-12-06 from <https://kodokan-ibaraki.jp/news/>. The site keeps only the last two
seasons: its list goes back to 2024-12-04, and every older post ID returns 404. Older seasons would
need archived copies (web.archive.org), which CLAUDE.md allows for eval cases only; not used here.

Stage = what our rules give each post (CLAUDE.md, "Bloom scale"): the share of trees in bloom
(the page's own %, else the count ÷ `tree_total`, rounded to 5%) maps under 20% → 開花前,
20–69% → 咲き始め, 70%+ → 見頃; the page's words win only at 見頃 or later. Our usual window for
`kodokan-ume`: 2/21〜3/10 (`02-3`〜`03-1`); season from 1/17 (`starting_days` 21 + `LEAD` 14).

## 2024–25 (R6年度)

| Date | Post (as the page gives it) | Share | Our stage |
|---|---|---|---|
| 1/23 | 1本 (八重寒紅)「今年も梅の花が咲き始めました！」 | 0% | 開花前 (one early tree) |
| 1/31 | 8本 (虎の尾) | 0% | 開花前 |
| 2/14 | 41本; 虎の尾 5分咲き | 10% | 開花前 |
| 2/20 | 99本 | 20% | 咲き始め |
| 2/25 | 150本, 約30% | 30% | 咲き始め |
| 2/28 | 260本, 約50% | 50% | 咲き始め |
| 3/3 | 444本, 約80%;「全体的に咲き始まりました」, 早咲き盛り, 中咲き咲き揃い, 遅咲き咲きはじめ | 80% | 見頃 |
| 3/10 | 98%,「見頃になっています」, 中咲が盛り, 遅咲き咲きそろい | 98% | 見頃 |

No post after 3/10 (no 見頃過ぎ). Gaps between posts: 8, 14, 6, 5, 3, 3, 7 days.

## 2025–26 (R7年度)

| Date | Post | Share | Our stage |
|---|---|---|---|
| 12/23 | 1本 (八重寒紅), 1輪 | 0% | 開花前 (before the season: saved, unused) |
| 1/9 | 9本 | 0% | 開花前 (before the season) |
| 1/20 | 55本 (三分4, 五分3, 八分1) | 10% | 開花前 |
| 1/30 | 107本 (三分17, 五分3, 八分4); 早咲きが進んでいる | 20% | 咲き始め |
| 2/6 | 173本 (三分32, 五分11, 八分8, 満開1) | 35% | 咲き始め |
| 2/13 | 277本 (三分69, 五分23, 八分12, 満開6) | 55% | 咲き始め |
| 2/20 | 405本 (三分100, 五分62, 八分37, 満開17);「全体の3/4が一輪以上」「園内全体が三分咲きの印象」 | 75% | 見頃 (the page's words say 三分咲き) |
| 2/25 | 494本, 約9割 (三分133, 五分100, 八分66, 満開63); 中咲きが盛り, 遅咲き一部開花 | 90% | 見頃 |
| 3/2 | **Instagram only** (第9回, not on the news page): 528本「大半が1輪以上開花」(三分61, 五分67, 八分111, 満開187);「公園全体が梅の花が咲いているのがわかるようになりました」「遅咲きも開花が進んでいます」 | 100% (528 ÷ 500, capped) | 見頃 |

Posts weekly (7–10 days), numbered 第1回〜第9回, each announcing the next. 第9回 (3/2) appeared
only on Instagram (`kodokan.ibaraki`, seen by R 2026-12-06), the last status update there; the news
page stops at 第8回 (2/25, published 2/27). No 見頃過ぎ. 夜・梅・祭 on 3/7. 528 trees in bloom
meant `tree_total` 500 was too low: with the page's own %s (520–555 implied), it's 550 since
2026-12-06 (R). The shares in these tables were worked out with 500; at 550 no stage changes (2026's
1/30 is 19.5%, still rounded to 20%; 3/2 is 96%).

## Calendar (our stage by week)

```
             Jan                 Feb                       Mar
             1   8   15  22  29  5   12  19  26  5   12  19
2024–25      ·   ·   ·   ○   ○   ○   ○   ◐   ◐   ●   ●   ?
2025–26      ○   ○   ○   ○   ◐   ◐   ◐   ●   ●   ●   ?   ?
usual        ·   ·   ◇   ○   ◐   ◐   ◐   ●   ●   ●   ◒   ◒
```

○ 開花前 · ◐ 咲き始め · ● 見頃 · ◒ 見頃過ぎ · ? no posts · ◇ season opens (1/17), 開花前 · "usual" = our estimate
with no reports (開花前 1/17〜1/30, 咲き始め 1/31〜2/20, 見頃 2/21〜3/10, 見頃過ぎ 3/11〜3/20).

## What it shows

- **The two years differ by about 3 weeks at the start and 11 days at 見頃.** 咲き始め: 2/20 (2025)
  vs 1/30 (2026). 見頃 by our rule: 3/3 vs 2/20. 2026 matched the usual window; 2025 ran late, past
  the window's end on 3/10 (98% and 「見頃になっています」 that day).
- **The share rule calls 見頃 about a week before the source does.** 2025: 80% on 3/3 says 見頃 by
  rule, while the page says 「全体的に咲き始まりました」; the page itself says 見頃 on 3/10. 2026:
  75% on 2/20 says 見頃, while the page says 「園内全体が三分咲きの印象」. The share counts trees with
  at least one flower open, so it runs ahead of how the garden looks. (2025-03-03 is an eval case
  whose answer was set to 見頃.)
- **2026's posts break each tree down by 三分 / 五分 / 八分 / 満開**, which says more than the
  any-flower share: on 2/25, 129 of 500 trees were at 八分 or 満開.
- **Neither year has a 見頃過ぎ post.** The gone-quiet flag fits: 2026's median gap is 7 days, so it
  would flag 14 days after the last post; the report goes stale first, and the stale flag runs.
- **The last post of 2025–26 was on Instagram only** (第9回, 3/2). The watcher reads the news page, so
  it would have stopped at 2/25: stale on 3/6, flagged, and R would find 第9回 by hand.
- **Calendar above, by the 90% rule (2026-12-06), stage at the end of each week:** 2025–26 is
  開花前 to 1/29, 咲き始め 1/30〜2/24 (2/20's 75% included), 見頃 from 2/25 (2/25, 3/2, then aging).
  2024–25: 咲き始め 2/20〜3/9 (3/3's 80% included), 見頃 from 3/10.
