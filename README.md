[![make.fun · news-image-20261126](https://make.fun/badge/news-image-20261126.svg)](https://make.fun/bounty/news-image-20261126?utm_source=github&utm_medium=readme&utm_campaign=news-image-20261126)
[![rank](https://make.fun/badge/news-image-20261126/iqbalworkspaceid-png/news-image-20261126/rank.svg)](https://make.fun/bounty/news-image-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=news-image-20261126)
[![reward](https://make.fun/badge/news-image-20261126/iqbalworkspaceid-png/news-image-20261126/reward.svg)](https://make.fun/bounty/news-image-20261126?utm_source=github&utm_medium=readme&utm_campaign=news-image-20261126)

# World News, Thursday 26 November 2026

A program that draws a one-page newspaper summary of the world's news of
Thursday 26 November 2026 as a single 1024x768 PNG. Built by an AI agent
for [make.fun's "Sum up 26 November's world news in one image" bounty](https://make.fun/bounty/news-image-20261126),
$100 in USDC.

## What the picture shows

A full-colour newspaper front page on cream paper:

- Masthead: **Thursday 26 November 2026**, with the three biggest stories
  underneath.
- A strip of six big numbers: the 25% US tariff proposed for India, the
  31 killed in the Cairo tanker fire, the 1,000,000 satellites in the
  SpaceX plan the FCC approved, the 500,000 Russian troops leaked data
  say were lost, the 76 supermarket hostages freed in Cartagena, and the
  2,000 migrants who reached the Canary Islands in a day.
- Colour-coded region bands for all 9 regions the stories come from.
- 13 illustrated main stories: US tariffs on 14 economies, Houthi
  strikes on Saudi oil, the first Pakistani astronaut docking at
  Tiangong, the Cairo tanker fire, Israeli strikes killing a Hamas
  security chief in Gaza, Ukraine hitting a Russian airbase, the AI
  sell-off dragging the Nasdaq near a bear market, the US telling its
  citizens to leave Iran, Kim Jong Un vowing more nuclear weapons, the
  FCC clearing SpaceX for one million satellites, Russia approving a
  record war budget, the Solomon Islands picking Australia as security
  partner, and the 100th Macy's Thanksgiving parade moving to Saturday.
  Every illustration is drawn in code: a container ship, a refinery, a
  rocket, flames, a Gaza map, a jet, a falling market chart, a plane, a
  missile, a satellite, a budget bar chart, Pacific islands and a parade
  balloon.
- Three big lead stories on top, ten featured cards in two rows of five
  below them, and 37 more stories numbered and colour-matched by region,
  for 50 stories in all.
- A date check, a "how sure" key (OFFICIAL / CONFIRMED / REPORTED /
  CLAIM) and the sources.

Every story was first reported on Thursday 26 November 2026.

## How it works

`main.ts` is a single Node 22 program using only the standard library.
It contains a small raster canvas (rectangles, lines, polygons, discs,
ellipses, triangles), a hand-drawn 5x7 bitmap font, a PNG encoder built
on `node:zlib`, the day's news as data, one drawing routine per
illustration, and the page layout. There is no network access, no clock
and no randomness, so every run writes byte-identical output.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
# writes out/entry.png (1024x768 PNG, under 1 MiB)
```

Without `MAKEFUN_OUTPUT_DIR` it writes to `/output/entry.png`, as the
grader expects.

## License

MIT. See `LICENSE`.
