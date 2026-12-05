<div align="center">
  <img src="TabHarbor/icons/128.png" width="96" height="96" alt="Tab Harbor icon" />
  <h1>Tab Harbor</h1>
  <p><strong>Save the tabs you love. Clear the clutter. Pick up where you left off.</strong></p>
  <p><strong>A free, open-source alternative to the OneTab Google Chrome extension.</strong></p>
  <p>A local-first Chrome tab manager with nested collections, fast search, and optional encrypted Google Drive backups.</p>
  <p>
    <a href="https://github.com/nhtofa/Tab-Harbor/releases"><img alt="Latest source version: 1.3.1" src="https://img.shields.io/badge/version-1.3.1-0d9488"></a>
    <img alt="Free and open source" src="https://img.shields.io/badge/Free%20%26%20Open%20Source-0d9488">
    <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-blue"></a>
    <img alt="Chrome Manifest V3" src="https://img.shields.io/badge/Chrome-Manifest%20V3-4285F4">
    <img alt="Chrome 120 or newer" src="https://img.shields.io/badge/Chrome-120%2B-475569">
    <img alt="Local first" src="https://img.shields.io/badge/local--first-optional%20sync-0d9488">
  </p>
  <p><a href="#quick-start">Get started</a> · <a href="#features">Features</a> · <a href="#moving-from-onetab">Migrate from OneTab</a> · <a href="#google-drive-backup--sync">Sync &amp; backup</a> · <a href="https://github.com/nhtofa/Tab-Harbor/issues">Feedback</a></p>
</div>

---

## Your browser tabs, organized

Stop keeping every page open just so you won't forget it. Capture a window, arrange links in named folders, find them later, and restore exactly what you need. Your library works without a cloud account; Google Drive is optional.

| Save | Organize | Restore |
| :--- | :--- | :--- |
| Capture a tab, a window, highlighted tabs, or all windows. | Build nested folders, move items with drag and drop, and search by title or domain. | Open one link, a selection, or a whole group in the window you choose. |

## Quick start

**Requirements:** desktop Google Chrome 120+; no Node.js, build step, or account is needed to install.

1. [Download the source ZIP](https://github.com/nhtofa/Tab-Harbor/archive/refs/heads/main.zip) or clone the repository:

   ```sh
   git clone https://github.com/nhtofa/Tab-Harbor.git
   ```

2. Extract the ZIP to a permanent folder if you downloaded it.
3. In Chrome, open `chrome://extensions` and enable **Developer mode**.
4. Click **Load unpacked** and select the **TabHarbor** folder (the folder directly containing `manifest.json`), not the repository root.
5. Pin Tab Harbor to your toolbar. Right-click its icon and select **Open library**.

> [!TIP]
> A normal toolbar click saves **and closes** eligible tabs in the active window by default. Choose **Keep browser tabs open** to capture a snapshot instead. Export a library JSON before major changes or upgrades.

For the complete instructions, see the [extension guide](TabHarbor/README.md). To update, replace the files in the existing unpacked extension folder, then click **Reload** on its Chrome extensions card. Keep the same installation location and back up your data first.

## Features

| Feature | What you can do |
| --- | --- |
| Flexible capture | Save a window, individual tab, highlighted tabs, tabs on either side, or all windows. |
| Nested collections | Organize tabs into named groups and folders, merge groups, and move items in batches. |
| Drag and drop | Reorder items, move them between groups, or drop web links and supported import files. Keyboard and touch move controls are available. |
| Powerful search | Find words, exact phrases, notes and domains; jump to groups or folders with Ctrl/Cmd+K. |
| Library management | Use stars, tasks, notes, locks, Quick list, duplicate review, undo and recoverable Trash. |
| Smart restoration | Restore selected tabs or groups, with pinned tabs and Chrome tab group metadata. |
| Portable data | Import OneTab text, bookmarks HTML or library JSON; export readable files and standalone shared lists. |
| Optional cloud sync | Back up and synchronize encrypted collections through your own Google Drive. |

## Moving from OneTab

The included [OneTab Migration companion](OneTabMigration/README.md) converts supported exports into Tab Harbor-compatible bookmarks HTML, with preview, duplicate detection and verification.

- Open [OneTab-Migration.html](OneTabMigration/OneTab-Migration.html) **from your downloaded copy** (or double-click `START-WINDOWS.bat` on Windows).
- Load a supported export, inspect the preview and resolve any issues.
- Download bookmarks HTML and import it through Tab Harbor's **Import & export**.
- Verify the imported library before deleting anything in OneTab.

The companion runs locally and is separate from the extension. Text exports cannot preserve missing group names or hierarchy. The optional, read-only snapshot adapter targets known OneTab schemas and is not an official OneTab API. Keep original exports and recovery files private.

## Google Drive backup & sync

| Option | How it works | Best for |
| --- | --- | --- |
| Drive for desktop | Choose a dedicated Drive-synced folder and use the same recovery key on each computer. | Simple encrypted file-based backups. |
| Personal Apps Script | Deploy the supplied [bridge](TabHarbor/google-drive/) in your own Google account and pair it with the extension. | Sync without a desktop folder and optional revocable shared pages. |

Private backup payloads are encrypted with AES-256-GCM before leaving the browser. Local browser storage and ordinary exports are readable; intentionally shared links and titles are not encrypted for recipients. Keep the recovery key and pairing token private. Losing every copy of the recovery key prevents backup decryption.

See the [setup instructions](TabHarbor/README.md#connect-google-drive) and [privacy policy](PRIVACY.md).

## Repository layout

```text
Tab-Harbor/
├── TabHarbor/          # Chrome extension; load this folder
│   ├── manifest.json
│   ├── google-drive/   # Optional personal Apps Script bridge
│   ├── tests/          # Node.js tests
│   └── vendor/         # Third-party QR encoder and notices
├── OneTabMigration/    # Standalone offline migration utility
│   └── tests/          # Migration tests
├── .github/            # CI, issue templates and PR template
└── LICENSE             # MIT license for original project code
```

## Development

Install Node.js 22+ to run the existing automated tests; there are no npm dependencies to install.

```sh
cd TabHarbor
npm test
cd ../OneTabMigration
node --test tests/core.test.cjs
```

For manual checks, load the unpacked extension in a separate test profile, use disposable URLs, and test capture, restore, import, folder moves, Trash recovery and optional Drive sync. Browser integration checks with a real Google account require your own setup. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Project links

| Resource | Purpose |
| --- | --- |
| [Releases](https://github.com/nhtofa/Tab-Harbor/releases) | Version history and downloads |
| [Changelog](CHANGELOG.md) | What's new |
| [Contributing](CONTRIBUTING.md) | Development and pull requests |
| [Privacy policy](PRIVACY.md) | Data handling and permissions |
| [Security policy](SECURITY.md) | Responsible vulnerability disclosure |
| [Issues](https://github.com/nhtofa/Tab-Harbor/issues) | Bugs and feature ideas |

## License

Original project code and documentation are available under the [MIT License](LICENSE). The vendored QR library retains its [original notices and distribution license](THIRD_PARTY_NOTICES.md).

Tab Harbor is an independent project, not affiliated with OneTab, Google or the Chrome Web Store. OneTab is a trademark of its respective owner.

<div align="center">
  <p><strong>Less clutter. More focus.</strong></p>
  <p>If Tab Harbor helps you, consider starring the repository or contributing a fix.</p>
</div>
