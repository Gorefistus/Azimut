# Azimut Live OCR

This experimental second-monitor window attaches to `EscapeFromTarkov.exe` using Windows Graphics Capture. It waits for the game, samples its window about every 650 ms while visible and runs Windows OCR locally. The desktop and other applications are outside the capture target. No key presses, game memory access, screenshot files or raid history writes are involved.

The window shows a live preview and the last recognized extraction list, raid outcome, kill list and statistics. The result buttons recall the latest reading of each type in this session. They do not form a verified raid record. Pause stops the capture process. Restarting clears the readings. Windows may show a capture border around the game.

## Run on Windows

Use a Windows 11 SDK, .NET Framework 4.8, Go, Node.js 22+ and the Windows OCR language pack for the game UI. Install the project dependencies with `npm ci`. WebP support depends on the system decoder. From the repository root in PowerShell, run

```powershell
./experiments/ocr/build.ps1
& ./.work/ocr-bin/Azimut-OCR.exe
```

Keep `ReadScreen.exe` beside `Azimut-OCR.exe`. The app uses the language in the game's `Game.ini` and offers a Russian/English override. Open the in-game extraction list for a few seconds. After the raid, keep each results screen visible long enough for OCR. Click the preview to inspect a frame.

For offline checks on specific files and parser tests, run

```powershell
node experiments/ocr/scan.mjs en-US .work/ocr/ex3.webp .work/ocr/kills3.png
node --test experiments/ocr/parse.test.mjs
```

Replace the example paths with local files. Use `ru-RU` for Russian. The probe prints recognized player names in the raw text. Keep the output private.

## What to verify

- Live mode reads the title area and the upper-right HUD. When it sees a post-raid heading it reads the full table and the central badge. Partial reads during a fade are suppressed for up to eight seconds.
- Exit names use the existing bilingual dictionary. An unknown or ambiguous name has a null title. Transit rows stay separate. A match does not establish that an exit is usable.
- Kill counts cover successfully recognized visible rows only. A gap or a scrolled list sets `incomplete`. A contiguous run starting at 1 cannot rule out additional rows below the fold. Decimal separators in distances are unreliable.
- A missing result stays null. Check the original before trusting XP or any other numeric value. The samples below cover the English UI. The Russian HUD and death status have also been observed in a live Factory raid. Some numbers and rows may be missed.

## Reference images

The screenshots stay outside the repository. These are manual expectations, not measured OCR accuracy.

| Local filename | Visible content | Source |
| --- | --- | --- |
| `ex3.webp` | Ground Zero • four exits and one transit | [Shacknews](https://www.shacknews.com/article/145085/complete-burning-rubber-escape-from-tarkov) · [image](https://d1lss44hh2trtw.cloudfront.net/resize?sign=3Fi_kzgZCGlWM6xrFJvLK_HSlCZBUlgXo29GCHd-SBE&type=webp&url=https%3A%2F%2Fshacknews-www.s3.amazonaws.com%2Fassets%2Feditorial%2F2025%2F07%2Fescape-from-tarkov-ground-zero-taking-the-car-extract.jpg&width=986) |
| `ex4.png` | Factory • five exits, cropped SPT mod illustration | [RaidTimeToy](https://forge.sp-tarkov.com/mod/2183/rtt-raidtimetoy) · [image](https://i.imgur.com/8PDDCMx.png) |
| `ex7.webp` | Shoreline • six exits and one transit, low resolution | [WeMod](https://wand.com/maps/escape-from-tarkov/shoreline/checklist/place-of-interests/extraction-point) · [image](https://api-cdn.wemod.com/game_map_pin/1547913/750.webp) |
| `end2.jpg` | Raid end • Killed in Action, 335 XP, 00:17:30 | [Markus](https://www.heiolenmarkus.com/blog/escape-from-tarkov-ux-review) · [image](https://www.heiolenmarkus.com/images/blog/escape-from-tarkov-ux-review/raid-ended-by-shot-in-the-face.jpg) |
| `stats2.png` | Factory statistics • standing +0.01, least damaged area HEAD | [Dignitas](https://dignitas.gg/articles/tarkovs-hardcore-wipe-made-easy-tarkov-arena-guide) · [image](https://cdn.sanity.io/images/ccckgjf9/production/760d0e4b9d95f1bcfea155e9e3b426545242e6fd-1280x720.png?auto=format&fit=scale&max-h=1080&max-w=1920&q=50) |
| `kills3.png` | Woods • one boss, two Scavs and one USEC | [Reddit](https://www.reddit.com/r/EscapefromTarkov/comments/1j5vip6/pve_is_way_too_easy_suggestion/) · [image](https://i.imgur.com/TL2KK0k.png) |
| `kills1.jpg` | Offline • rows 72–80, nine Scavs, no location column | [Games Finder](https://gameslikefinder.com/article/tarkov-offline-mode/) · [image](https://gameslikefinder.com/wp-content/uploads/tarkov-offline-factory.jpg) |
