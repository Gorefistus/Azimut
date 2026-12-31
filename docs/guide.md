# Azimut user guide

[← Back to the README](../README.md) · [Download Azimut](https://github.com/Gorefistus/Azimut/releases/latest)

[Setup](#setup) · [Live OCR](#live-ocr) · [Language](#language) · [Updates](#updates) · [HQ](#hq) · [Profiles](#profiles) · [Quests](#quests) · [History](#history) · [Heatmap](#heatmap) · [Local data](#local-data)

## Setup

1. Open **Settings**. Look for **Logs connected** and check the screenshot folder. Azimut searches the Windows registry for EFT, including Steam installations. If it can't find the game, choose **EFT logs folder** and select the entire `Logs` folder containing the `log_…` subfolders. The default screenshot folder is `Documents\Escape from Tarkov\Screenshots`.
2. At the start of a raid, Azimut opens the map named in the game log. Take a screenshot using EFT's built-in action. Use the key shown in the bottom bar. [Check the screenshot binding](#screenshot-key). Azimut gets your position and camera heading from the PNG filename. Screenshots from Steam and Windows Snipping Tool don't include that information.
3. Click the crosshair on the right to zoom in and keep your arrow centered. Dragging the map turns off tracking. The arrow turns gray after 30 seconds. The dotted line connects known points in straight segments. Your position between screenshots is unknown.

## Live OCR

**Settings → EFT recognition · OCR** is on by default. Windows processes the game window on your PC. Azimut never uploads screenshots or frames. It discards each frame after reading it. Recognition can increase CPU usage, reduce FPS and cause stuttering. Turn OCR off if performance suffers. The map can still track your position from EFT screenshot filenames.

1. Check **EFT language**. Azimut reads the language from EFT's `Game.ini`. You can choose English or Russian manually. Windows needs the corresponding OCR language pack.
2. In a tracked raid, show the extraction list. Click a recognized name to locate it on the map. Amber markers indicate uncertain matches. Confirm requirements and timers in the game. A missing marker can mean OCR missed a name.
3. After the raid, pause briefly on the outcome, kill list and statistics. Scroll long lists slowly. Azimut combines numbered rows with faction totals from combat statistics. Missing rows appear as counts without guessed names or weapons. HQ totals cover the raids with recognized data.

**Borderless** mode reads the visible game window while EFT is in focus. Switching apps pauses capture. **Background** mode uses Windows Graphics Capture and may show a system border. The OCR process exits when the log indicates a return to the main menu. If this signal is missing, a ten-minute limit applies after raid end. The next tracked raid starts recognition again.

## Live tracking recovery

Open **Settings → Diagnostics** while EFT is running. The panel refreshes every second. Check the application log name and modification time against the current game session. A readable log can belong to a previous session. Look for **Raid start**, **Detected by** and **Map**.

| Detected by | What happened |
| --- | --- |
| `GameStarted` | EFT logged the usual raid start. |
| `TRACE-NetworkGameCreate 6` | EFT logged the final network creation step after the map was identified. |
| `GameSpawned + GameStarting` | If no other signal arrives within 25 seconds, Azimut opens the map provisionally. Automatic screenshots wait for a start marker or a fresh EFT screenshot. **Confirmed by** shows which one arrived. |
| EFT screenshot (PNG) | A new screenshot started the route on the map identified in the log. The first point's timestamp serves as the start time, so the recorded duration can be shorter than the raid. |

If you're already playing and the map is still loading in Diagnostics, use EFT's own screenshot key. Recovery needs a known map loaded within the last 20 minutes, a new PNG with a matching timestamp and nonzero coordinates inside that map's bounds. A menu return or a new game session clears the pending start. Reopening Azimut can restore a saved route even after screenshot cleanup.

Take a screenshot with EFT's own screenshot key. **Detected PNG** shows the last file event, including rejected screenshots. **Latest in folder** reflects the latest file still present after cleanup. **Route point** shows the last recorded position in the most recent raid. If a valid screenshot arrived before the raid start, the panel can show when Azimut recovers it.

Use **Copy diagnostics** to share a text summary. It excludes paths, filenames, coordinates, images and raw log lines. It includes local times, the map identifier and whether the screenshot path uses OneDrive. Nothing is sent automatically.

You can open Azimut before EFT. If you select a dated `log_…` session inside `Logs`, Azimut follows its parent folder so the next game session can be detected. If the automatically detected log folder is missing, Azimut retries discovery. Manually chosen folders keep their paths.

Azimut listens for new PNGs and checks the screenshot folder every two seconds for missed events. When the game writes the raid start late, Azimut checks for screenshots taken since that start time. Cleanup runs separately after the route is saved. If tracking still stalls, check both folder paths in Settings and confirm EFT is writing the active log and coordinate-bearing PNGs there.

## Language

Starting in version 1.1.0, **Settings → Language** offers **System**, **English** and **Русский**. The default, **System**, uses Russian when the Windows display language is Russian and English otherwise. You can change this setting between raids.

## Updates

If you're on 1.0.0, [download the latest EXE](https://github.com/Gorefistus/Azimut/releases/latest/download/Azimut.exe) once, close Azimut and replace your old copy.

Starting in version 1.1.0, Azimut checks GitHub Releases on startup and every six hours by default. To turn off scheduled checks, clear **Automatically check GitHub** in **Settings**. You can still select **Check for updates** manually. Update prompts wait until you're out of the raid.

Select **Update and restart** to begin the download. Azimut compares the downloaded executable's SHA-256 checksum with the digest GitHub publishes for the release asset. After a successful check, Azimut replaces its executable and restarts. The previous executable stays beside the app with the suffix `.azimut-previous`. If Windows fails to launch the new executable, Azimut tries to restore the previous one. Your settings and routes stay in [local storage](#local-data).

## Screenshot key

Open **Settings → EFT screenshot** to see the shortcuts saved in `%APPDATA%\Battlestate Games\Escape from Tarkov\Settings\Control.ini`. Azimut reads the `MakeScreenshot` entry every three seconds. If the file is missing or unreadable, check your key in EFT. Azimut never writes to the game's settings.

The default <kbd>Print Screen</kbd> binding may open Windows Snipping Tool. The warning appears when the key is bound in EFT, even if Windows interception is disabled. The bottom bar prefers another assigned shortcut, such as <kbd>Insert</kbd>. You can also change the Print Screen shortcut in [Windows keyboard settings](https://support.microsoft.com/en-us/accessibility/windows/make-your-mouse-keyboard-and-other-input-devices-easier-to-use).

## Screenshot cleanup

In **Settings → After saving a point**, choose what happens to new raid screenshots. The switches are mutually exclusive. Your choice persists across restarts.

| What you want | Setting |
| --- | --- |
| Keep the original PNGs | Leave both switches off. |
| Move screenshots to the Windows Recycle Bin | Turn on **Recycle screenshots after saving**. This is the default for new installs. |
| Delete screenshots without using the Recycle Bin | Turn on **Delete screenshots permanently**, then select **Enable deletion**. This is off by default. |

> [!WARNING]
> Permanent deletion cannot be undone through the Recycle Bin. It applies to future screenshots. Switching back does not restore deleted files.

<img src="images/screenshots.png" width="348" alt="EFT screenshot keys and the confirmation prompt for permanent deletion">

Cleanup applies only to fresh, recognized PNGs on a local fixed drive during a detected raid. Azimut saves the point to disk first and waits for EFT to close the file. Permanent deletion checks the file identity, PNG signature and final chunk. If saving the route fails, the file stays in place. Old screenshots, restored history and manual imports are excluded. Azimut never empties the Recycle Bin or switches to permanent deletion when recycling fails.

## Automatic Insert

**Automatic Insert** is off by default. The setting persists across restarts. Azimut only uses a standalone <kbd>Insert</kbd> binding. If it disappears or the controls file becomes unreadable, automatic input pauses. Azimut never presses a different screenshot key. On Steam, take screenshots manually. Automated key presses may violate [Steam's rules on macros](https://store.steampowered.com/subscriber_agreement/#4) and lead to account restrictions. The [map creators' terms](../public/map-terms.txt) also address automation scripts.

When enabled, the first attempt is scheduled 5–13 seconds after the detected start. Azimut waits for confirmation before scheduling any input. If that time has already passed, a fresh countdown starts when tracking is confirmed and the feature is enabled. By default, Azimut waits 15–35 seconds between subsequent attempts. Click the × next to the countdown at the bottom of the map to turn it off.

Under **Settings → Screenshot interval**, enter whole seconds from 5 to 10,800 and click **Save**. Use **5** and **5** for a fixed five-second interval, or **8** and **20** to pick a new delay between eight and twenty seconds each time. Changing the range restarts a running repeat countdown. The initial delay stays at 5–13 seconds. Saving the interval leaves Automatic Insert on or off as you set it.

![Screenshot interval settings](images/interval.png)

Azimut needs an accessible screenshot folder and a detected active raid. It checks that EFT is in focus before each attempt. It skips the attempt if another window has focus or you're holding Shift, Ctrl, Alt, Win or Insert. The timer stops when the game signals the end of the raid. Log entries can arrive late, and the game may ignore an automated key press. The map only updates when a new screenshot has coordinates in its filename.

## HQ

Open **HQ** between raids to plan your next run. Click **Map** to return to the map. A new raid opens its map automatically. When the raid ends, close the summary to return to HQ. Use **Recent raids** to reopen a summary or edit the outcome, even for raids without screenshots. **History** lists only routes with saved points.

### Reading your stats

- **Today** starts at local midnight. **7 days** includes today and the previous six days. **All time** covers available logs and saved routes for the selected mode, including previous seasons. A raid counts toward the day it started.
- Raids without screenshots remain visible in HQ while their logs are available. HQ excludes raids with no recorded mode and raids with an estimated end time after a crash.
- **Survival rate** divides the number of raids marked **Survived** by the total marked **Survived**, **Killed**, **Missing in action**, **Left raid** or **Run-through**. It excludes unknown outcomes, transits and disconnects. Manual outcomes take priority over logs.
- **Tracked distance** counts only routes with at least two recorded positions.

### Where to go

Azimut ranks maps by the number of active quests with known destinations. A quest counts once per map, even if it has several objectives there. Changing the stats period leaves your active quest list unchanged. Click a map to see its objectives and active quests.

Check off items and keys under each map as you pack. Quantities show how many to bring. Checkmarks sync with **Items** and **Keys**. If you've packed only part of a stack, enter the exact count under **Items**.

In **Where to go**, **Items** or **Keys**, right-click to hide one unit or key. Hold **Shift** and right-click to hide the remaining quantity in that row. Click **Undo** within seven seconds to reverse the last click or open **Hidden** to restore the full hidden quantity later. Hiding keeps your packed quantities and quest progress intact. It applies to the current map, quests and game profile. If a new quest needs the same item, its quantity appears separately.

## Profiles

The mode selector next to the PMC and Scav filters defaults to **Auto**. Azimut reads `Session mode` from the game log and tracks PvE, PvP and seasonal PvP separately. During a raid, the logged mode takes priority. Between raids, select any profile. History shows that profile's routes along with older routes that lack a mode.

### Seasonal PvP

Azimut looks for a profile creation response in the `backend` log followed by a profile selection confirmation in `application` within two minutes. **Quests** shows the profile creation date. For seasonal PvP only, Azimut ignores quest statuses and manual marks from before that date. It saves the date locally in case the game removes older logs. If either entry is missing during initial setup, Azimut can't detect the season start automatically. Your full raid history stays available.

### PMC and Scav extracts

At the start of a raid and during replay, Azimut filters extracts by role. For online raids, it compares the selected profile with the profile that entered the raid. If it can't compare them, it looks for the role in the pre-raid group settings for that map. Azimut excludes profile IDs from the archive. A green dot marks the detected role. Always check individual extract availability in the game.

You can switch between PMC and Scav even during a raid. The next detected raid selects the filter again. If the role is unknown, Azimut uses your saved manual filter. To disable automatic switching, turn off **Filter extracts by raid role** in Settings. Azimut can recover roles for older raids while the corresponding logs are available.

## Quests

Open **Quests → Journal**. **Active** shows your current quests. **On map** shows all quests with pins on the current map. Search covers the entire catalog. Click a quest title for its requirements, then click a pin to zoom to the objective.

Use the selector on the right to choose **Not started**, **Active**, **Completed** or **Failed**. Older log events leave manual changes in place. A new event for the same quest updates its status. Click **Manual** to restore the status from the logs.

Quest statuses come from game notifications and may be incomplete. Quests missing from the current catalog appear as **Unknown quest** with a shortened ID.

### Objective progress

Open an active quest in **Journal** or click a yellow flag on the map. Check an objective when you finish it. For objectives with a quantity, use **+** and **−** or type the number completed. These marks are manual. The log still controls the overall quest status unless you correct it yourself.

For example, after marking two fuel stashes on Woods, check those two objectives in **Small Things, Big Help**. Only the third flag remains, and **Items** and **HQ** now list one MS2000 marker. The remaining count updates even if you leave the raid. A key shared with another unfinished objective stays on the list.

Packing an item leaves the objective open. Recording its use reduces the packed count for the same map. Undo an objective in the journal to bring the pin and requirement back. Check your loadout again if you also need to restore a packed item.

### Quest catalogs

Each mode has a separate offline catalog. **Settings → Quest catalogs** shows the number of quests and the bundled date or last successful check for each mode. Choose **Update all catalogs** between raids to refresh immediately. The selected mode goes first.

**Update daily from tarkov.dev** is on by default. Azimut checks each mode when its last successful check is at least 24 hours old. New downloads wait until you're out of the raid. A failed check leaves the working catalog in place. Azimut can retry after an hour or you can refresh manually. Turning off automatic catalog updates leaves the GitHub app updater unchanged.

Updates include quest names and objectives, required items and keys, and Kappa flags. Map geometry, lock coordinates and the general item dictionary ship with the application. A new key may appear without a lock position or with a shortened item ID. Saved statuses and objective marks use stable IDs and stay separate for each mode and detected season.

### Kappa

**Kappa** counts the quests marked as required in the selected mode's catalog and shares their statuses with **Journal**. **The list may be incomplete** and may differ from the game's current requirements.

Use **Kappa → Collector items** to track items before the quest unlocks. Checking off an item leaves the quest status unchanged. You still need to turn items in through the game.

### What to bring

- **Items** lists what to bring for active quests that require stashing items, marking targets or using an item in the raid. Choose a map under **Bring into raid**. Once a raid starts, the current map is selected by default. Counts combine requirements across quests on the same map. Interchangeable items share a total. The list excludes items to find and turn in, sell or use in weapon builds. See **Journal** for weapon and equipment requirements.
- **Keys** covers one location or all of them. HQ defaults to all maps. The map view defaults to the current location. Click a location name to zoom to the lock. You can't switch locations during a raid. Keys that open the same lock are grouped together.
- Check items off manually or adjust quantities with **+** and **−**. Select **Remaining** to hide completed entries. Azimut doesn't read your stash. It saves checkmarks locally for each mode and each detected seasonal profile.

### Alerts and landmarks

During a raid, a new screenshot can trigger an alert for nearby objectives, taking elevation into account. Click the alert to zoom to the objective. **Nearby objective alerts** works independently of quest flags. Choose 25, 50 or 100 m under **Alert radius**. The default is 50 m. To trigger the same alert again, record a position at least 20 m beyond the radius, then return. Alerts are disabled for detected Scav raids, manual imports and history replay.

Under **Settings → Map display**, toggle quest flags, screenshot pings, nearby landmarks, map labels and raid start or end alerts. The journal keeps updating when flags are hidden. After each screenshot, the lower-left panel shows up to three nearby landmarks with straight-line distances. The arrows point relative to the top of the map. Click a landmark to zoom in.

## Maps and limitations

- Between raids, click the map name at the top to choose a location. Under **Settings → Open screenshots**, select up to 500 PNGs from a single raid. Azimut orders them by modification time. Manual imports replace the displayed route without adding an entry to History. Choose the correct map first because PNG filenames don't include the location.
- Azimut includes 13 maps. Variants of a location share a map. The top points toward +Z and the right edge toward +X. Automatic floor selection uses elevation and building boundaries where available. Switch floors manually if needed.
- Press <kbd>Ctrl</kbd> + <kbd>F</kbd> to search the current map. Use **Layers** to choose which markers to show. Keys appear at their locks. A number next to an icon indicates a group. Click it or zoom in. The PMC and Scav filters change which extracts you see. Check availability and conditions in the game. Terminal has no extract list.
- Azimut checks the `application`, `push-notifications` and `errors` logs once per second. Without logs, you can select the map manually and use screenshots, but automatic history and cleanup are unavailable. Recording pauses if the location is unknown. A crash can leave a raid without an end marker. The next game session or a three-hour timeout closes that raid.

## Raid summary

At the end of a raid, the summary shows the location, time between log entries, screenshot count and any known role, mode and outcome. The green dot marks your first recorded position and the gold dot marks your last. The summary also shows nearby landmarks and distances. Tracked distance adds up the straight lines between recorded positions on the map. This requires at least two screenshots. Your actual route may have been longer.

Press <kbd>Esc</kbd> to close the summary. To reopen it, click the chart icon in **History**. For raids without screenshots, go to **HQ → Recent raids**. The next raid opens its map automatically. To skip the post-raid screen, turn off **Raid summary** in Settings.

## Raid outcomes

In **History**, each route has an outcome selector on the right. You can also use it on the replay timeline. Azimut reads the result when the EFT error log contains a `NetworkGame.GameStopped received. ExitStatus` entry timestamped within the raid. Many game versions omit this entry. When the log has no result, Azimut tries to read the outcome badge using [live OCR](#live-ocr).

Choose **Settings → Fallback raid outcome** to set a default for new raids. The initial setting is **Killed**. You can also choose **Survived**, **Run-through**, **Missing in action**, **Left raid**, **Transit**, **Disconnected** or **Unknown**. Choose **Unknown** to leave missing results unmarked.

Azimut records your preference when it detects the end of a raid, even if the summary is disabled or there are no screenshots. Changing this setting leaves previous raids alone. A star (\*) identifies a default in the summary, history, replay and HQ. These outcomes count toward the survival rate and heatmap under the same rules as other results.

Manual corrections have highest priority, followed by a confirmed log entry, the recognized outcome and finally the default. Select the first option in a raid's outcome menu to clear a manual correction. WebView2 stores defaults and manual corrections locally, separate from the result reported by EFT.

## History

**Settings → Hide raids before first launch** is on by default. It excludes raids completed before you first opened Azimut from History, HQ statistics, recent raids and the heatmap, including the **All time** view. A raid already in progress at first launch remains visible. Turn the switch off to include the earlier records again. The filter leaves game logs, saved routes, outcomes and quest progress intact.

Settings shows the cutoff in local time. New installations record the first launch. Versions before 1.3.1 did not save this timestamp, so an upgrade uses the creation time of the existing Azimut profile folder as an estimate. If the folder was copied or recreated, the date may differ from your original first launch.

After returning to the game menu, click **Review route** in the raid summary or return to the map. Open **History** and choose a raid by location, date and time. The number on the right is the screenshot count. Replay starts at the last screenshot.

Use the **←** and **→** buttons, your keyboard's arrow keys or the slider, or click a point on the route. Coordinates, time, heading, floor and nearby landmarks follow the selected screenshot. Yellow shows the route up to that point. Gray shows the rest. **Back to raids** returns to the list. The circular arrow at the bottom closes replay. Starting a new raid closes the archive automatically.

If you launch Azimut mid-raid, it restores the current map and available points. At startup, it also compares the modification times of remaining PNGs with past raid times. Editing or copying a file can change its timestamp and place it in the wrong raid. Routes without recorded positions stay out of History.

## Heatmap

In HQ, select a location with screenshots and click the expand icon. You can also enable the heatmap under **Layers** on the main map. Both views share the same time period.

**Visits** shows screenshot density across all floors. Red marks the highest density for the selected map and period. How often you take screenshots affects the result. **Deaths** uses only the last screenshot from each raid marked **Killed**. The actual death location may differ from your last recorded position. The heatmap switches off when the next raid starts.

## Local data

Azimut reads the EFT screenshot binding, logs, PNG filenames and file timestamps. Permanent deletion also checks the PNG signature and end marker. Live OCR runs locally. Azimut never reads game memory or sends coordinates, screenshots or frames to a server. With Automatic Insert enabled, Azimut asks Windows for the path and start time of the process that owns the active window. App updates use GitHub. Quest updates download public quest data and English and Russian translations from `json.tarkov.dev`. Azimut sends no telemetry or quest progress.

Azimut stores these files under `%APPDATA%\AzimutCustoms`.

| File | Contents |
| --- | --- |
| `routes-ocr.json` | Routes and recognized raid data, including combat counters and kill rows. Images, player names and raw OCR text are discarded. |
| `routes.json` | Earlier route archive. Azimut imports these routes and leaves the original file untouched. |
| `insert-interval.json` | Minimum and maximum repeat delay for Automatic Insert |
| `first-run.txt` | First launch time used by the optional history filter |
| `quest-catalogs\` | Last working catalog and translations for each game mode |
| `logs.txt`, `folder.txt` | Paths to the log and screenshot folders |
| `cleanup.txt`, `auto-insert.txt` | Screenshot cleanup and Automatic Insert preferences |

The bundled OCR helper is unpacked on demand under `%LOCALAPPDATA%\AzimutCustoms\ocr` and checked against the embedded copy before use. You only need to download `Azimut.exe`.

WebView2 stores OCR preferences, filters, language preferences, viewing mode, default and manual raid outcomes, quest statuses, objective progress and packing lists locally. From quest notifications, Azimut saves only the quest ID, status, mode and event time. Once the PNGs are gone, `routes-ocr.json` may be your only copy of a route.

Battlestate Games has not confirmed permission for automated processing of logs and screenshot filenames. See the [EFT license agreement](https://www.escapefromtarkov.com/legals/license_agreement?lang=en).

## Building and testing

On Windows x64 with Go 1.25.6 or later, Node.js 24, .NET Framework 4.8 and the Windows 11 SDK, run `.\build.ps1` in PowerShell. The first build needs access to the npm registry and Go module downloads. The script tests map geometry, parsing and folder monitoring, then builds the executable. You don't need the Wails CLI.

The executable icon lives in `azimut_windows_amd64.syso`. After updating `public/azimut.svg`, run `node scripts/icon.mjs` with Edge installed, then run `windres -I scripts -i scripts/azimut.rc -O coff -o azimut_windows_amd64.syso` with MinGW x64.

Use `npm run dev` to work on the interface. In the browser you can view maps and search for markers. Run `Azimut.exe` to access game files.

After building, run these additional checks in PowerShell.

```powershell
node tests/smoke.mjs
node tests/raids.mjs
node tests/hq.mjs
node tests/supplies.mjs
node tests/language-updates.mjs
node tests/screenshots.mjs
node tests/outcomes.mjs
node tests/ocr.mjs
node tests/diagnostics.mjs
$env:GOCACHE = "$PWD\.work\gocache"
$env:GOMODCACHE = "$PWD\.work\gomod"
go test -tags "integration,desktop,production" -run TestDesktop -count=1 .
```

The first script checks the interface in Edge. The second covers map switching, settings and the archive. The third uses test data to check HQ, map recommendations and the heatmap. The fourth checks items, keys, Kappa and alerts. The fifth checks language selection and update prompts using a simulated release. The sixth checks key detection, Print Screen warnings and cleanup controls. The seventh covers raid defaults and late log entries. The eighth checks both OCR languages, extract markers, combat reports and settings. The ninth checks live diagnostics and the contents of the copied report. The final command launches a hidden WebView2 window and tests a raid from start to finish, including sending a temporary test file to the Recycle Bin.
