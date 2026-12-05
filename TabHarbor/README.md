# Tab Harbor

A Chrome Manifest V3 tab manager with Google Drive backup and sync. The extension runs directly from the extracted folder. No build or package installation is needed.

## Install

1. In Windows File Explorer, right-click the ZIP, choose **Extract All**, and extract it to a permanent folder named **TabHarbor**. Open this folder and confirm that it contains **manifest.json**.
2. Open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select the extracted **TabHarbor** folder containing **manifest.json**.
3. Right-click the Tab Harbor toolbar icon and choose **Open library**. A normal click saves and closes the eligible tabs in the active window.
4. To bring in old tabs, use OneTab’s text export and paste it under **Import & export**.

Open **guide.html** for step-by-step setup, backup recovery, and sharing instructions. In the app it is available under **Google Drive → Open setup guide** before connecting.

## Updating an existing installation

Extract the ZIP and copy its contents into the folder Chrome already uses for Tab Harbor. The new `manifest.json` belongs directly in that folder. Open `chrome://extensions`, click **Reload** on the existing Tab Harbor card and reopen its library. The card should show version **1.3.2**.

If you connected Google Drive with version 1.3.1 or earlier, follow the instructions in **guide.html** to update your Apps Script deployment, rotate its pairing token and reconnect your devices with your existing recovery key.

## New in 1.3.1 — OneTab migration companion

Use the standalone [OneTab migration utility](../OneTabMigration/README.md) to preserve named groups and folder hierarchy from supported OneTab exports. Download the repository ZIP, extract it, then open `OneTabMigration/START-WINDOWS.bat` or `OneTabMigration/OneTab-Migration.html`. Preview, review duplicates, generate bookmarks HTML and verify the imported subtree. The utility runs offline and is separate from the extension runtime; no new extension permissions or automatic access to OneTab data. Read the migration guide for metadata limitations and read-only extraction instructions.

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

The private library is encrypted before leaving Chrome. Backups are dated, and recovery adds a new folder. The two methods use distinct file layouts. Switching methods starts with the current local library. The extension polls for remote changes approximately every two minutes while running and schedules a sync after local edits. Drive for desktop must finish transporting the files between computers. Local JSON and text exports are readable.

## Features

- Capture a window, current tab, highlighted tabs, either side, other tabs, or all windows. Direct capture to a named group. Choose one-click capture or the popup.
- Restore individual links, selected links, or groups. Choose the current window, a new window, or smart window selection. Preserve pinned tabs and Chrome tab group metadata. Optionally discard restored background tabs.
- Organize using nested folders, named groups, drag and drop, group merging, bulk selection, a quick list, stars, tasks, notes, item locks and recoverable Trash.
- Search titles, links and notes in the library or from the address bar. Configure shortcuts, duplicate handling, startup behavior, excluded sites and theme.
- Exchange OneTab text lists or full-fidelity Tab Harbor JSON. Text files use one URL per line with an optional title after a space, vertical bar and space.
- Share standalone HTML or publish selected groups and links through the personal Drive web app. Public pages contain only the selected web links and titles. Private backups never use public permissions.

## Verification

Run `node --test tests/*.test.js` from this folder with Node.js 22 or newer. Tests use disposable records and Chrome/Drive test doubles. The setup guide includes the steps to connect a real account. The optional bridge handles encrypted backup objects of up to approximately 25 MB per request and is subject to Apps Script quotas. The folder method avoids that bridge limit.

Tab Harbor is an independent implementation. The source and visual design are original. OneTab is a trademark of OneTab Ltd. Local QR encoding includes the vendored Arase implementation distributed with qrcode-terminal. Notices are in **vendor**.
