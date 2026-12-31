<div align="center">
  <img src="public/azimut.svg" width="82" height="82" alt="">
  <h1>Azimut</h1>
  <p><strong>An Escape from Tarkov map for your second monitor</strong></p>
  <p>Pick a map based on your quests, pack the right keys and gear, then replay your route after the raid.</p>
  <p>
    <a href="https://github.com/Gorefistus/Azimut/releases/latest/download/Azimut.exe"><img alt="Download Azimut.exe for Windows x64" src="https://img.shields.io/badge/Download-Azimut.exe-ffc267?style=for-the-badge&labelColor=212c30"></a>
    <a href="https://github.com/Gorefistus/Azimut/releases/latest/download/Azimut-windows-x64.zip"><img alt="Download ZIP for Windows x64" src="https://img.shields.io/badge/Windows_x64-ZIP-79e0b8?style=for-the-badge&labelColor=212c30"></a>
  </p>
  <p>
    <a href="https://github.com/Gorefistus/Azimut/releases">All releases</a> ·
    <a href="docs/guide.md">User guide</a> ·
    <a href="#build-from-source">Build from source</a> ·
    <a href="https://github.com/Gorefistus/Azimut/issues">Report a bug</a>
  </p>
</div>

![Azimut HQ showing raid stats, a heatmap and suggested maps for active quests](docs/images/headquarters.png)

**Before a raid**, open **HQ → Where to go**. Maps with the most active quests appear first. Each map lists the keys and quantities of items to bring. Check them off as you pack. Right-click to hide one unit or Shift + right-click to hide the whole stack. Use **Hidden** to bring it back. Your checklist stays in sync with **Quests**.

**During a raid**, Azimut opens the map it detects in the game log. Take an in-game screenshot to see your position, heading and nearby landmarks. **Your position updates with each new screenshot.** A dotted line connects recorded positions in straight segments.

**After a raid**, open the summary and step through your route. The heatmap in HQ shows where you took the most screenshots or where you last recorded a position before dying.

| Raid map | Summary and route |
| :---: | :---: |
| [![Player position, quest objectives and nearby landmarks](docs/images/map.png)](docs/images/map.png) | [![Raid summary showing the route and tracked distance](docs/images/report.png)](docs/images/report.png) |

## Quick start

1. Download [Azimut.exe](https://github.com/Gorefistus/Azimut/releases/latest/download/Azimut.exe) or extract the [ZIP](https://github.com/Gorefistus/Azimut/releases/latest/download/Azimut-windows-x64.zip). You need **Windows x64** and the [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/). Maps and quest data come with the app.
2. Run `Azimut.exe`. Press <kbd>Win</kbd> + <kbd>Shift</kbd> + <kbd>←</kbd> or <kbd>→</kbd> to move the window to your second monitor. Press <kbd>F11</kbd> for full screen.
3. Open **Settings** and look for **Logs connected**. If Azimut can't find the game, select the `Logs` folder in your EFT installation. Check the screenshot folder too. The default is `Documents\Escape from Tarkov\Screenshots`.
4. Press the EFT screenshot key shown at the bottom of the map. **Settings → EFT screenshot** lists all bindings. If <kbd>Print Screen</kbd> opens Windows Snipping Tool, use the alternative shown or assign a different key in EFT. Azimut reads coordinates from the **PNG filename**. Steam screenshots and Windows Snipping Tool captures lack those coordinates.

> [!IMPORTANT]
> **Recycle screenshots after saving** is on by default. To keep originals, leave both cleanup options off. **Delete screenshots permanently** is off by default and requires confirmation. It bypasses the Recycle Bin. [How screenshot cleanup works](docs/guide.md#screenshot-cleanup)

## What's new in 1.4.1

**Hide gear you no longer need.** In **HQ → Where to go** or **Quests → Items**, right-click to hide one item or hold Shift and right-click to hide the rest of that stack. For example, if you've packed two of four markers, one right-click changes the list to two of three. You can also right-click a key in **HQ** or **Quests → Keys**.

Click **Undo** within seven seconds to reverse your last click. Open **Hidden** to restore gear later, even after restarting Azimut. Hidden quantities stay separate by map, quest and profile, so a new quest can still ask for the same item. [Packing list guide](docs/guide.md#where-to-go)

## What's new in 1.4.0

**Each profile now uses its own quest catalog.** Azimut ships with separate PvP, PvE and seasonal PvP data. **Settings → Quest catalogs** shows the count and date for each profile. Automatic updates from tarkov.dev run daily by default. You can also refresh all three manually. If an update fails, the last working catalog stays available offline.

**Mark individual objectives** in the journal or click a yellow flag on the map. Mark two of the three fuel stashes on Woods and HQ will show one remaining MS2000 marker. Finished pins disappear and shared keys stay on your list until the last relevant objective is done. Progress is manual and saved separately for each profile. [How objective tracking works](docs/guide.md#objective-progress)

| Objective progress | Quest catalogs |
| :---: | :---: |
| <img src="docs/images/progress.png" width="348" alt="Two of three fuel stashes marked on Woods"> | <img src="docs/images/catalogs.png" width="306" alt="Quest counts and dates by mode with the daily refresh setting"> |

## Tracking and history

- **Live tracking recovery.** Azimut checks for missed PNGs every two seconds, catches up when the raid start arrives late and follows new EFT log sessions. Screenshot cleanup runs independently of log reading.
- **Missing start marker?** Take a fresh EFT screenshot. When the current log identifies the map, Azimut can start tracking from that point. [Settings → Diagnostics](docs/guide.md#live-tracking-recovery) shows which event triggered tracking and why a screenshot was skipped.
- **History starts at first launch.** By default, earlier raids are excluded from History, HQ stats and the heatmap. Turn off **Settings → Hide raids before first launch** to see them again. Existing installations use the profile folder's creation time as an estimate. [How the filter works](docs/guide.md#history)

## Live OCR and screenshot timing

**Live OCR is on by default.** Open the extraction list in EFT to highlight matching exits on the map. After the raid, pause briefly on the outcome, kill list and combat statistics screens. Azimut adds what it can read to your report and HQ. Check exit conditions in EFT and correct missed outcomes in History.

> [!IMPORTANT]
> **Screenshots and captured frames never leave your PC.** Windows OCR processes frames locally. Azimut discards the frames and saves recognized raid data locally. Recognition can increase CPU usage, lower FPS or cause stuttering. If you notice slowdowns, turn off **Settings → EFT recognition · OCR**. Screenshot-based position tracking still works.

| Recognized extracts | Combat report |
| :---: | :---: |
| [![Factory map with matching extractions highlighted](docs/images/ocr-map.png)](docs/images/ocr-map.png) | [![Raid report with the kill list and combat statistics](docs/images/ocr-report.png)](docs/images/ocr-report.png) |

OCR needs the Windows OCR language pack for your EFT interface (English or Russian). By default, switching away from EFT pauses capture. Returning to the main menu stops recognition until the next raid. [Capture modes and troubleshooting](docs/guide.md#live-ocr)

**Custom screenshot timing.** Under **Settings → Screenshot interval**, choose a minimum and maximum in whole seconds, starting at **5 seconds**. Use the same value twice for a fixed interval. The default is 15–35 seconds after the first shot. Automatic Insert stays off by default. [Timing and limitations](docs/guide.md#automatic-insert)

## Screenshot settings

- **Screenshot shortcuts.** Azimut reads the saved EFT bindings, warns about Print Screen and suggests an alternative when available. [Check your key](docs/guide.md#screenshot-key)
- **Three cleanup choices.** Keep new screenshots, recycle them or permanently delete them after recording the route point. Earlier cleanup settings carry over.

## Language and updates

- **English and Russian.** Azimut uses Russian if your Windows display language is Russian and English otherwise. Switch languages between raids under **Settings → Language**.
- **In-app updates.** Azimut checks GitHub Releases on startup and every six hours. You can also check in **Settings**. Prompts wait until you're out of the raid. You choose when to download. [How updates work](docs/guide.md#updates)

## Quests and profiles

| Goal | Where to look |
| --- | --- |
| Track accepted and completed quests | **Journal** picks up quest events from the logs. Set missing statuses manually. |
| Find an objective | **Map** marks objectives with yellow flags and can alert you when a new screenshot puts you near one. |
| Pack for a raid | **Items** lists what to bring for stashing, marking targets or using in a raid. **Keys** shows where to use each key. |
| Work toward Kappa | **Kappa** tracks required quests and includes a separate Collector checklist. The quest list may be incomplete. |
| Record a raid outcome | Open **HQ → Recent raids** to enter an outcome the game didn't log. |

Azimut tracks **PvE, PvP and seasonal PvP** separately. By default, it detects your mode from the game log. You can switch profiles between raids. [How season detection and PMC or Scav filters work](docs/guide.md#profiles)

## Privacy and game rules

Your routes and settings stay on your PC. Azimut reads EFT settings, game logs, PNG filenames and file timestamps. Permanent deletion also checks the PNG signature and end marker. With OCR enabled, Azimut reads text from the game window locally. It never uploads screenshots, captured frames or coordinates and never reads game memory. App update checks go to GitHub. Quest updates download public catalogs from tarkov.dev. Your quest progress stays local. There is no telemetry. [Local data and storage](docs/guide.md#local-data)

> [!WARNING]
> **Automatic Insert is off by default.** Automated key presses may violate [Steam's rules on macros](https://store.steampowered.com/subscriber_agreement/#4) and lead to account restrictions. On Steam, take screenshots manually.
>
> The [map creators' terms](public/map-terms.txt) explicitly mention automation scripts. Permission to use the maps with Automatic Insert is unconfirmed. We recommend taking screenshots manually.
>
> Azimut is an unofficial project. Battlestate Games has not confirmed permission for automated processing of logs and screenshot filenames. Review the [EFT license agreement](https://www.escapefromtarkov.com/legals/license_agreement?lang=en) before using Azimut.

## Build from source

On Windows x64, install Go 1.25.6 or later, Node.js 24, .NET Framework 4.8 and the Windows 11 SDK. The first build needs access to the npm registry and Go module downloads.

```powershell
git clone https://github.com/Gorefistus/Azimut.git
cd Azimut
.\build.ps1
```

The script installs dependencies, compiles the OCR helper, runs the tests and builds a single `build\Azimut.exe` with the helper embedded. You don't need the Wails CLI. [Development and additional tests](docs/guide.md#building-and-testing)

## Credits and licenses

- [Third-party libraries and components](public/THIRD-PARTY.txt).
- [Vector maps](https://github.com/the-hideout/tarkov-dev-svg-maps) by Shebuka and The Hideout contributors. Azimut changes the colors, rotation and floor display. The maps and these changes are available under [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) for noncommercial use only. The authors prohibit use in cheats. See the [license](public/map-license.txt) and [authors' terms](public/map-terms.txt).
- [Map bounds and floors](https://github.com/the-hideout/tarkov-dev/blob/main/src/data/maps.json) by tarkov.dev under the [MIT license](public/data-license.txt). Raster plans for The Lab, The Labyrinth and Icebreaker come from [tarkov.dev](https://tarkov.dev/).
- The [tarkov.dev API](https://tarkov.dev/api) provides mode-specific quest data for [PvP](https://json.tarkov.dev/regular/tasks), [PvE](https://json.tarkov.dev/pve/tasks) and [seasonal PvP](https://json.tarkov.dev/pvp-season/tasks). Map reference data, lock positions and general item names use the bundled regular dataset. Azimut adds community callouts. Landmark coordinates are approximate.
- [Tarkov Monitor](https://github.com/the-hideout/TarkovMonitor) and [TarkMap](https://github.com/kidkoala1/TarkMap) served as references for screenshot filename formats.
