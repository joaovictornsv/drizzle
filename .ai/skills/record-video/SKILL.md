---
name: record-video
description: Record a background video of the Drizzle game (a walk or a flight along a route, no HUD, with the game's music and ambient sound) with tools/record.mjs, then write its YouTube title and description and its entry for the free videos page, and once the user sends the YouTube and Drive links, open the PR that adds it to the page. Use when asked to record, film or make a video of the game, a walk, a flight or a flyover.
---

# Record a video

The videos are for the free background videos page, `/videos/` (`videos/index.html`,
listed in `videos/videos.json`). The flow is:

1. Ask what to record.
2. Make a test take.
3. Record.
4. Check the video and hand over the upload details.
5. The user uploads the video and sends the links.
6. Open a PR that adds the video to the page.

`tools/record.mjs` does the recording. It starts its own Vite server and a fullscreen
Chrome on the laptop screen, loads the game with the chosen settings, and starts the
built-in route walker (`src/tour.js`). ffmpeg then records that screen and the game's
own sound. The sound goes to a private Pulse output while it records, so nothing else
gets in and nothing is heard on the speakers. Everything it starts is removed when it ends.

```sh
node tools/record.mjs --help
node tools/record.mjs --map=village --list         # stops (landmarks, districts) and themes of a map
node tools/record.mjs --map=island --stops=hotel,tower,downtown --theme=sunset --test=10
node tools/record.mjs --map=island --stops=hotel,tower,downtown --theme=sunset --duration=10:00 --loop
```

## 1. Ask

Ask with one AskUserQuestion. Run `--list` for the map first, so you offer real stops and themes:

- **Map**: island or village.
- **Route**: 1 to 8 stops, in order, as landmark ids or district names. Suggest a route
  that fits the mood. Long straight streets suit a walk, and the coast and the bay suit
  a flight. Ask about **walk or fly** only if the user mentions it. The default is walk.
- **Theme**: the map's themes from `--list`. On the island, `cycle` changes from day
  to night during the video. Mention that.
- **Duration** (optional): without it, the video ends a few seconds after the last stop.

Defaults, which change only when the user asks for something else:

| Setting | Default | Flag |
|---|---|---|
| HUD, messages, map | hidden | `--hud` shows them |
| Rain | off | `--rain` |
| Pace (walk and flight) | slow | `--pace=normal\|fast` |
| Mode | walk | `--mode=fly` |
| Music / ambient | 40% / 5% | `--music=` `--ambient=` (ambient is rain on the island, the harbour in the village) |
| Video | 1920x1080, 60 fps, H.264 + AAC | `--fps=` |
| File | `~/Videos/drizzle-<map>-<mode>-<theme>-<date>.mp4` | `--out=` |

With a duration and 3 or more stops, add `--loop`, so the route keeps going instead of
the walker standing still or the plane circling. With fewer than 3 stops, warn the
user that the video may end on a still scene.

A route takes longer than it looks on the map. A slow walk covers roughly one island
block (80 m) every 40 to 60 s, counting waits at crossings. A fast flight over the
whole village took under a minute.

## 2. Test take

Before recording:

- The screen must be **unlocked**: `cinnamon-screensaver-command -q` must say *inactive*.
  The script refuses while it is locked. Ask the user to unlock it and to leave the
  laptop screen alone during the take.
- The NVIDIA card does the rendering. Run `nvidia-smi`. If something else is using the
  card heavily, ask before starting.

Run `--test=10` with the same flags. It prints a summary. Check that:

- `gpu` in the `ready` line names **NVIDIA**. If it names Intel, the video will
  stutter. Stop and say so.
- `keptUp` is true, which means the game drew at least 90% of `fps`. If it is false,
  run the test once more, because the first take after a fresh start compiles shaders.
  If it is still false, offer `--fps=30`.
- The frames look right. Take 3 stills with
  `ffmpeg -ss <t> -i test.mp4 -frames:v 1 shot<t>.png` at 2, 5 and 9 s and look at
  them. Check that there is no HUD or message, the theme is right, it is dry, and the
  walk has started.

## 3. Record

Run the full take in the background (`run_in_background`), then wait for it with
`t3_background_wait`. Don't poll it. It prints progress every 15 s. When it ends it
prints a JSON summary: file, duration, size, `gameFps`, `keptUp`. If ffmpeg or Chrome
fails partway, say so, and don't hand over a broken file.

## 4. Check and hand over

1. Make a contact sheet, one frame for every tenth of the video:
   `ffmpeg -i <file> -vf "fps=10/<seconds>,scale=480:-1,tile=5x2" -frames:v 1 sheet.png`.
   Look at it. Check that the route stays on its way and doesn't stand still or circle
   for long.
2. Write `<file>.json` next to the video. It has the upload details below, so they
   survive the session. Show the user:
   - the video, as a link to the file, and the contact sheet;
   - the YouTube **title** and **description**, ready to paste;
   - the upload settings: **Unlisted**, *No, it's not made for kids*, category
     *Gaming*. Name the Drive file `<id>.mp4` and share it as *Anyone with the link*.

### The details

- **id**: kebab-case from map, mood and kind, e.g. `village-golden-flight`,
  `island-rainy-night-walk`. Add `-2` and so on if `videos/videos.json` already has it.
- **title**: about mood, not about the map, e.g. *Golden hour flight over a fishing village*.
  It is the page title. The YouTube title adds ` · Drizzle (no copyright background)`.
- **YouTube description**, in this order:

  ```
  <one or two calm sentences: what you see, the mood, the time of day>

  Free to use, including in monetised work. Credit is welcome but not required:
  Footage: Drizzle (https://drizzle.joaovictornsv.dev)

  Download the original 1080p60 file: https://drizzle.joaovictornsv.dev/videos/
  Walk it yourself: https://drizzle.joaovictornsv.dev/?map=<map>

  Route: <stop> → <stop> → … · Theme: <theme name> · <dry|rain> · Sound: the game's own music and ambience
  ```

- **`videos/videos.json` entry**. The file is an array of these, oldest first:

  ```json
  {
    "id": "village-golden-flight",
    "title": "Golden hour flight over a fishing village",
    "map": "village",
    "kind": "flight",
    "duration": "12:04",
    "resolution": "1920x1080",
    "fps": 60,
    "weather": "clear",
    "time": "dusk",
    "youtube": "",
    "download": "",
    "size": "1.1 GB",
    "added": "<today, YYYY-MM-DD>"
  }
  ```

  - `kind`: `walk`, or `flight` for `--mode=fly`.
  - `weather`: `rain` with `--rain`, `fog` for the `mist` themes, `clear` otherwise.
  - `time` from the theme:

    | Theme | time |
    |---|---|
    | sunny | day |
    | mist (island) | day |
    | mist (village) | morning |
    | golden, sunset | dusk |
    | cyberpunk, dark | night |
    | cycle | `dusk to night` (it starts at 19:18 and keeps going) |

  - `duration` and `size` come from the summary. Use `m:ss`, or `h:mm:ss` over an hour.

## 5. Links in, PR out

The user sends a YouTube link and a Google Drive link.

- **youtube**: the video id from `youtu.be/<id>`, `youtube.com/watch?v=<id>` or `/shorts/<id>`.
- **download**: the Drive file id from `drive.google.com/file/d/<id>/...` or `?id=<id>`.
  The page builds the direct download link and the Drive fallback link from it. If the
  file is hosted somewhere else, store the full `https://` URL instead; the page uses it as is.

Read the entry from `<file>.json` (or rebuild it if it is missing), fill in both fields
and add it to the end of `videos/videos.json`.

1. Branch from an up-to-date `main`: `video/<id>`. Commit only `videos/videos.json`,
   with the message `Add <title> to the videos page`.
2. Push, open the PR (title as the commit, body: what the video shows, its YouTube
   link, the duration and size), and link it.
3. Before pushing, check the page: `npm run dev`, open `/videos/`, and open the new card. Its thumbnail
   and player should show the video.

## Notes

- Don't edit the game to make a recording work. The automatic mode is meant for this,
  so a problem in it is a bug to report.
- If Chrome can't use the NVIDIA card, see the comment above `NVIDIA` in
  `tools/record.mjs`: PRIME offload, NVIDIA's EGL driver and `--use-angle=gl-egl`.
  `--igpu` forces the Intel GPU, for comparison.
- Recording needs a real, unlocked screen. A headless take would not be a screen
  recording and would not use the GPU the same way. Offer it only if the user asks.
