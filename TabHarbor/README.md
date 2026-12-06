# Tab Harbor

A Chrome Manifest V3 tab manager with scheduled local backups and optional encrypted Google Drive backup and sync. The extension runs directly from the extracted folder. No build or package installation is needed.

## Install

1. In Windows File Explorer, right-click the ZIP, choose **Extract All**, and extract it to a permanent folder named **TabHarbor**. Open this folder and confirm that it contains **manifest.json**.
2. Open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select the extracted **TabHarbor** folder containing **manifest.json**.
3. Right-click the Tab Harbor toolbar icon and choose **Open library**. A normal click saves and closes the eligible tabs in the active window.
4. To bring in old tabs, use OneTab’s text export and paste it under **Import & export**.

Open **guide.html** for step-by-step setup, backup recovery, and sharing instructions. In the app it is available under **Google Drive → Open setup guide** before connecting.

## Updating an existing installation

Extract the ZIP and copy its contents into the folder Chrome already uses for Tab Harbor. The new `manifest.json` belongs directly in that folder. Open `chrome://extensions`, click **Reload** on the existing Tab Harbor card and reopen its library. The card should show version **1.5.0**. Your library, preferences and existing schedules carry over. Schedules created before this update keep separate-file mode.

If you connected Google Drive with version 1.3.1 or earlier, follow the instructions in **guide.html** to update your Apps Script deployment, rotate its pairing token and reconnect your devices with your existing recovery key.

## Scheduled backups

1. Open **Preferences** or **Google Drive** and choose **Scheduled backups → Add schedule**.
2. Name the schedule and choose **Local JSON file** or a connected **Google Drive**.
3. Choose a **Backup mode**: **Separate files — keep every backup** or **Overwrite — keep one current backup**. Set **Repeat** and your preferred times.
4. Check the next occurrence, select **Enable this schedule**, and choose **Save schedule**. Chrome may ask for optional downloads permission when you enable, resume or manually run a local schedule.

| Repeat | Example |
| --- | --- |
| **Daily** | Back up at 09:00 and 18:00 each day. |
| **Selected weekdays** | Back up on Mondays and Fridays at 17:30. Each selected day uses the same times. |
| **Monthly** | Back up on day 31 at 19:00. Shorter months use their last day. |
| **Every interval** | Back up every 6 elapsed hours from a chosen start. Intervals can use minutes, hours, days or weeks and must be at least 15 minutes. |
| **One time** | Back up at a future date and time. |

Each Chrome profile can have up to 20 schedules and up to 24 distinct times per daily, weekday or monthly schedule. Calendar schedules follow the computer’s timezone. When clocks move forward, a skipped time moves forward by the same amount. When clocks move back, a repeated time runs once. A fixed interval keeps its elapsed duration across clock changes.

Use **Edit**, **Pause**, **Resume**, **Delete** or **Run now** on a schedule. **Run now** leaves its next scheduled time in place. The panel shows the next run, last success or error, and recent activity. Schedule settings and run history stay in this Chrome profile, even when Drive library sync is connected.

Local backups are readable library JSON files in the `Tab Harbor Backups` folder under Chrome’s Downloads location. To restore one, open **Import & export → Choose file** and review the library import preview. Drive backups are encrypted through the existing connection. Recover them through **Google Drive → Show backups**, using the original recovery key. Manage how long backup files are kept in Downloads or Drive.

Chrome must be running for backups to run. After Chrome reopens or the computer wakes, each schedule with missed runs attempts one backup of the current library and resumes its regular timing. Scheduled failures can retry after about 5 minutes, then 10 minutes, for up to three attempts per occurrence. An exhausted one-time schedule shows **Needs a new date**; edit it to schedule another attempt, or use **Run now** for a manual copy. If Chrome revokes access to a Drive-synced folder, use **Google Drive → Renew folder access**. A successful folder backup confirms the encrypted file was written. Drive for desktop controls when it uploads that file.

### Choose how backup files are kept

| Backup mode | Behavior |
| --- | --- |
| **Separate files — keep every backup** | Every run saves a new file. Local and Drive-folder filenames include the date; the Drive web app shows each snapshot with its date. This is the default for new and existing schedules. |
| **Overwrite — keep one current backup** | Each schedule keeps its own current file and replaces its contents on the next successful run. Renaming or changing the timing of the schedule keeps the same file. |

For local overwrite, the filename is `TabHarbor-latest-<schedule ID>.json` inside `Tab Harbor Backups`. Two schedules use different files. Switching modes leaves earlier files available; it does not combine or remove separate backups. **Run now** uses the selected mode too. Drive's automatic daily sync snapshots are independent of this per-schedule choice.

The Drive folder method writes the current encrypted file directly. The Apps Script method publishes the new encrypted copy before moving the previous file for that schedule to Drive Trash. The current copy appears under **Show backups** and can be recovered normally.

### Update an existing Drive web app

For overwrite through a previously deployed Apps Script bridge:

1. Open your existing Apps Script project and replace **Code.gs** with `google-drive/Code.gs` from this release. Save it.
2. Choose **Deploy → Manage deployments**, select your current web app, and click **Edit**.
3. Select **New version**, then **Deploy**. Using the existing deployment keeps its `/exec` URL and connection settings.
4. In Tab Harbor, edit a Drive schedule, choose **Overwrite**, save it, and use **Run now** to verify the connection.

The new operation reports an update instruction if the deployed bridge is too old. Local backups and the Drive folder method need only the extension update.

## New in 1.3.1 — OneTab migration companion

Use the standalone OneTab migration utility to preserve named groups and folder hierarchy from supported OneTab exports. Extract the companion ZIP, then open `START-WINDOWS.bat` or `OneTab-Migration.html`. Preview the results, review duplicates, generate bookmarks HTML and verify the imported subtree. The utility processes your files offline in a separate browser page. The migration guide covers metadata limitations and optional read-only extraction. [Download the companion ZIP](https://github.com/nhtofa/Tab-Harbor/releases/download/v1.5.0/onetab-migration-1.5.0.zip) · [Migration guide](https://github.com/nhtofa/Tab-Harbor/tree/main/OneTabMigration)

## Moving and dropping items in 1.3

| To do this | Use this gesture |
|---|---|
| Reorder saved tabs | Drag a dotted handle to the top or bottom half of a tab row. Release when the insertion line appears. |
| Move several tabs | Check the tabs, then drag the handle of any selected tab to a group. |
| Create a group from saved tabs | Drop the tabs on a folder, the library root, or the new-group drop area. |
| Organize groups and folders | In Manual order, drop a group above or below another group. Drop on a folder to move inside it. For folder cards, the side edges reorder and the center nests. |
| Move by keyboard or touch | Click or tap a handle, or focus it and press Enter. Search for a destination, choose a position and confirm **Move**. Touch users can also drag a handle directly. |
| Save a web link | Drag a web link from another window onto a saved group, folder or the library root. Review the links and choose **Save**. |
| Import a file | Open **Import & export**, drop a library JSON, OneTab TXT or bookmarks HTML file, review the preview and confirm. **Choose file** opens the same preview. |

While dragging, the status message names the destination. Press Escape to cancel. After moving saved items, choose **Undo** in the confirmation to restore their previous positions. Use **How to move** beside **Saved groups** for a quick reminder.

## New in 1.2

- Use **Jump to** or **Ctrl+K** (**Cmd+K** on Mac) to find a folder, group or workspace view. Use the arrows to highlight a result, Enter to open it and Escape to dismiss the switcher. The library search still finds saved tabs.
- On narrow windows, open the navigation menu for the full folder list and workspace tools. Breadcrumbs take you back to a parent folder. Folder cards show their direct contents, and **Show all** expands a long folder list.
- Use **Select page** for batch actions. Selected rows are highlighted, and the action bar stays in view when you scroll. Escape clears the selection. After moving items or duplicate copies to Trash, **Undo** restores that batch. You can also recover it later from Trash.
- Use the arrow beside the window-save button to choose a capture mode and check the eligible tab count. **Refresh count** checks again if you change your browser tabs. Both the popup and the Save tabs screen label whether saving will close your tabs or keep a copy.

## New in 1.1

- **Find a tab.** Search by multiple words, an exact phrase in quotation marks, or a domain such as `site:github.com`. Combine them, for example `site:github.com "release notes"`. The library also searches group names and folder paths. **Most tabs first** brings large groups to the top.
- **Browse large collections.** The library shows up to 80 rows per page. Ctrl/Cmd+A selects the visible page. A group's **Restore** opens all matching tabs in that group, including matches on later pages. Set **Preferences → Library row spacing → Compact** to fit more on screen.
- **Review duplicates.** Open **Duplicates → Review copies** to see each copy's folder, group and notes. **Select plain extras** keeps copies with notes, stars, tasks, locks, pins, Quick list or Chrome group information. When all copies are plain it keeps the oldest. Review your selection and choose **Move to Trash**. **Trash → Recover** brings the batch back.
- **Transfer browser bookmarks.** Under **Import & export → Browser bookmarks**, choose an HTML export, review the counts and name the new folder. Nested and empty folders are preserved. Direct bookmarks appear in a group called **Bookmarks**. **Download bookmarks HTML** exports live links and their hierarchy. Use full library JSON for notes, flags and Trash. Both file types contain readable addresses.
- **Save a snapshot.** Turn on **Keep browser tabs open after saving** in Preferences, or choose **Keep browser tabs open** for a single capture in the toolbar popup or the Save tabs screen.

## Connect Google Drive

| Method | Setup | Sharing |
| --- | --- | --- |
| Google Drive for desktop | Choose a dedicated synced subfolder on each computer and use the same generated recovery key. | Export a standalone HTML list. |
| Personal Google Apps Script web app | Deploy the two files in **google-drive** to your Google account. Pair the extension with its deployment URL, pairing token and recovery key. | Publish a revocable web page with copy, open-all and QR controls. |

The private library is encrypted before leaving Chrome. The first sync write of each UTC day creates a dated snapshot. **Back up now** and scheduled Drive backups can create additional snapshots even if the library hasn’t changed. Recovery adds a new folder. The two methods use distinct file layouts. Switching methods starts with the current local library. The extension polls for remote changes approximately every two minutes while running and schedules a sync after local edits. Drive for desktop must finish transporting the files between computers. Local JSON and text exports are readable.

## Features

- Capture a window, current tab, highlighted tabs, either side, other tabs, or all windows. Direct capture to a named group. Choose one-click capture or the popup.
- Restore individual links, selected links, or groups. Choose the current window, a new window, or smart window selection. Preserve pinned tabs and Chrome tab group metadata. Optionally discard restored background tabs.
- Organize using nested folders, named groups, drag and drop, group merging, bulk selection, a quick list, stars, tasks, notes, item locks and recoverable Trash.
- Search titles, links and notes in the library or from the address bar. Configure shortcuts, duplicate handling, startup behavior, excluded sites and theme.
- Exchange OneTab text lists or full-fidelity Tab Harbor JSON. Text files use one URL per line with an optional title after a space, vertical bar and space.
- Share standalone HTML or publish selected groups and links through the personal Drive web app. Public pages contain only the selected web links and titles. Private backups never use public permissions.

## Verification

Run `node --test tests/*.test.js` from this folder with Node.js 22 or newer. Tests use disposable records and Chrome/Drive test doubles. The setup guide includes the steps to connect a real account. The optional bridge handles encrypted backup objects of up to approximately 25 MB per request and is subject to Apps Script quotas. The folder method avoids that bridge limit.

For the optional real-browser backup check, install Playwright and its Chromium binary separately, then run `node tests/browser-smoke.cjs`. `TAB_HARBOR_PLAYWRIGHT` can point to an existing Playwright package and `TAB_HARBOR_BROWSER` to an existing Chromium executable. The test uses disposable data and profiles, and pregrants downloads permission in a temporary extension copy because headless Chrome cannot answer the native permission dialog. It checks schedule controls and modes, repeated overwrite runs producing one updated file, separate runs retaining both files, actual downloads and their history URLs, JSON recovery, a closed library page, and browser restart catch-up. The shipped manifest is unchanged by the test.

Tab Harbor is an independent implementation. The source and visual design are original. OneTab is a trademark of OneTab Ltd. Local QR encoding includes the vendored Arase implementation distributed with qrcode-terminal. Notices are in **vendor**.
