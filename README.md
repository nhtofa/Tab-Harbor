<div align="center">
  <img src="TabHarbor/icons/128.png" width="96" height="96" alt="Tab Harbor logo" />
  <h1>Tab Harbor</h1>
  <h2>The Free &amp; Open-Source OneTab Alternative for Google Chrome</h2>
  <p><strong>Fewer open tabs. A more organized browser. Everything within reach.</strong></p>
  <p>Save hundreds of tabs, organize them into nested collections, find them in seconds, and restore them when you need them — with optional encrypted Google Drive backup and sync.</p>
  <p>
    <a href="https://github.com/nhtofa/Tab-Harbor/releases/download/v1.5.0/tab-harbor-1.5.0.zip"><img src="https://img.shields.io/badge/Download%20Tab%20Harbor-0d9488?style=for-the-badge&amp;logo=github&amp;logoColor=white" alt="Download Tab Harbor 1.5.0 ZIP" /></a>
    <a href="#moving-from-onetab"><img src="https://img.shields.io/badge/Switch%20from%20OneTab-334155?style=for-the-badge" alt="Read the OneTab migration guide" /></a>
  </p>
  <p>
    <a href="CHANGELOG.md"><img src="https://img.shields.io/badge/version-1.5.0-0d9488" alt="Version 1.5.0" /></a>
    <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT license" /></a>
    <img src="https://img.shields.io/badge/cost-free-0d9488" alt="Free to use" />
    <img src="https://img.shields.io/badge/Chrome-120%2B-4285F4?logo=googlechrome&amp;logoColor=white" alt="Chrome 120 or later" />
    <img src="https://img.shields.io/badge/Manifest-V3-64748b" alt="Manifest V3" />
    <img src="https://img.shields.io/badge/storage-local--first-0d9488" alt="Local-first storage" />
  </p>
  <p><a href="#why-tab-harbor">Why Tab Harbor?</a> · <a href="#quick-start">Install</a> · <a href="#features">Features</a> · <a href="#moving-from-onetab">Migrate</a> · <a href="#scheduled-backups">Backups</a> · <a href="#google-drive-backup-and-sync">Sync</a> · <a href="#frequently-asked-questions">FAQ</a></p>
</div>

---

## Why Tab Harbor?

Looking for a free OneTab alternative? Tab Harbor gives you a dedicated library for the websites you want to keep, without leaving every browser tab open.

It is an independent, MIT-licensed project. Use its core features without an account, a subscription, or a cloud service. Your own Google Drive is available as an optional backup and sync destination.

| Save | Organize | Find | Restore |
| :--- | :--- | :--- | :--- |
| Capture your browser tabs with a click. | Arrange them in named groups and nested folders. | Search by title, URL, domain, or notes. | Reopen individual links or entire groups. |

**Especially useful for:** research, studying, software development, project management, and anyone who regularly opens more tabs than they can manage.

## Quick start

**What you need:** Desktop Google Chrome 120 or newer. No Node.js, build process, or account is required to install or use the local library.

| Step | What to do |
| :---: | :--- |
| **1** | Extract the release ZIP into a permanent folder named **TabHarbor**. [Download the ZIP](https://github.com/nhtofa/Tab-Harbor/releases/download/v1.5.0/tab-harbor-1.5.0.zip) |
| **2** | Open Chrome and enter `chrome://extensions` in the address bar. |
| **3** | Enable **Developer mode** and click **Load unpacked**. |
| **4** | Select the extracted **TabHarbor** folder containing `manifest.json`. |
| **5** | Pin Tab Harbor using Chrome's Extensions menu. Right-click its toolbar icon and choose **Open library**. |

> [!TIP]
> A regular toolbar click saves **and closes** eligible tabs in the current window by default. Select **Keep browser tabs open** to save a copy without closing anything.

<details>
<summary><strong>Prefer Git? Install from the repository</strong></summary>

```sh
git clone https://github.com/nhtofa/Tab-Harbor.git
```

Follow steps 2–5 above, selecting the cloned `Tab-Harbor/TabHarbor` folder.

</details>

<details>
<summary><strong>Already using Tab Harbor? Update safely</strong></summary>

1. Open **Import & export → Download library JSON** to back up your existing library.
2. Download the updated release ZIP and extract it.
3. Replace the extension files inside your existing unpacked extension folder. Keep the same installation location.
4. Open `chrome://extensions`, click **Reload** on the existing Tab Harbor card, and reopen the library.

See the [detailed extension guide](TabHarbor/README.md) for more information.

</details>

## Features

| Feature | What it does |
| :--- | :--- |
| **One-click tab capture** | Save a single tab, highlighted tabs, a window, tabs on either side, or all windows. Keep open tabs when you want a snapshot. |
| **Nested folders & groups** | Organize large collections into meaningful categories, merge groups, and move multiple items at once. |
| **Drag & drop** | Reorder saved tabs, move groups into folders, and drop web links or supported files into the library. Keyboard and touch move controls are also available. |
| **Fast search** | Search titles, URLs, group names, folder paths and notes. Use exact phrases or domain filters such as `site:github.com`. |
| **Smart restoration** | Restore individual links, selected tabs, or whole groups. Choose a window and preserve saved pin and Chrome tab group information. |
| **Personal workspace** | Use stars, tasks, notes, locks and a Quick list to keep important links accessible. |
| **Duplicate management** | Review repeated URLs and choose which copies to move to recoverable Trash. Undo recent moves. |
| **Import & export** | Transfer OneTab text lists, bookmarks HTML, or full Tab Harbor library JSON. |
| **Scheduled backups** | Save library JSON to Downloads or encrypted snapshots to a connected Google Drive on your schedule. |
| **Encrypted Drive sync** | Optionally back up and synchronize encrypted library data through your own Google Drive. |
| **Portable sharing** | Export standalone HTML lists or publish revocable shared pages using your personal Apps Script bridge. |

### Try it with a real workflow

Imagine you have 25 tabs open for a research project:

1. Save the current window into Tab Harbor.
2. Create a folder called **Research** and groups such as **Articles**, **Videos**, and **References**.
3. Drag saved tabs into the appropriate groups, add notes, or star important links.
4. Search the library and restore only the links you need.
5. Export a library JSON or enable encrypted Drive backups to keep a recovery copy.

**Useful shortcuts:** `Ctrl+K` / `Cmd+K` opens the library's quick navigation; `Ctrl+A` / `Cmd+A` selects the visible page. In the library, try searching `site:github.com "release notes"`.

## Moving from OneTab

You do not have to start over. Tab Harbor supports OneTab text imports directly and includes a separate offline migration companion for supported exports with more structure.

| | Quick import | Structured migration |
| :--- | :--- | :--- |
| **Best for** | Moving URLs and titles quickly | Preserving available folder and group names and ordering |
| **Input** | OneTab text export | Supported snapshots, bookmarks HTML or tree JSON |
| **Tool** | Tab Harbor's Import & export | Included OneTab Migration companion |
| **Limitations** | Missing names and hierarchy cannot be recovered | Undocumented schemas and unsupported metadata may not transfer |

### Option A — Quick import

1. Export or copy your saved URLs from OneTab, where supported by your installed version.
2. Open Tab Harbor → **Import & export**.
3. Paste the OneTab text list or choose a text export file, review the preview, and import.
4. Check your new groups and links.

### Option B — Preserve more of your organization

1. Extract the migration companion and open `OneTab-Migration.html`, or double-click `START-WINDOWS.bat` on Windows. [Download the companion ZIP](https://github.com/nhtofa/Tab-Harbor/releases/download/v1.5.0/onetab-migration-1.5.0.zip)
2. Use a supported source export. See the [migration guide](OneTabMigration/README.md) for the optional read-only snapshot method and supported formats.
3. Preview the source and prepared output, check counts and review duplicates.
4. Download the generated bookmarks HTML, then import it into Tab Harbor.
5. Export the Tab Harbor library JSON and verify the imported subtree with the migration companion.

> [!IMPORTANT]
> Keep OneTab installed and retain its original exports until you have verified your imported data. Plain text exports do not include original group names, nesting or flags. The snapshot adapter is best-effort, not an official OneTab API. The companion does not modify your source data; some metadata cannot be transferred.

[Read the complete migration guide →](OneTabMigration/README.md)

## Scheduled backups

Open **Preferences** or **Google Drive**, then choose **Scheduled backups → Add schedule**. For example, save a local JSON copy every day at 09:00 and 18:00, or create an encrypted Drive snapshot every Friday. You can also choose a monthly date, a fixed interval of at least 15 minutes, or a one-time date and time. New schedules start paused until you enable them.

| Backup mode | Files you keep |
| --- | --- |
| **Separate files — keep every backup** | A new backup file each run. This is the default for new and existing schedules. |
| **Overwrite — keep one current backup** | One current file per schedule, replaced with the latest library each run. |

Choose the mode independently for each schedule. Changing modes keeps files already saved. For an existing Apps Script connection, update the included `google-drive/Code.gs` and redeploy the web app before using Drive overwrite mode. [Bridge update instructions](TabHarbor/README.md#update-an-existing-drive-web-app)

**Local JSON file** saves a readable backup under `Tab Harbor Backups` in Chrome’s Downloads location. Chrome asks for optional downloads permission when you enable or manually run a local schedule. Import a local backup through **Import & export → Choose file**. **Google Drive** stores an encrypted snapshot through your existing connection. [Schedule setup and recovery details](TabHarbor/README.md#scheduled-backups)

## Google Drive backup and sync

Your library works locally by default. If you want your collections backed up or synchronized across computers, choose one of the optional Drive methods.

| Google Drive for desktop | Personal Google Apps Script |
| :--- | :--- |
| Choose a dedicated Drive-synced folder on each computer. Use the same recovery key. | Deploy the included [Apps Script bridge](TabHarbor/google-drive/) in your own Google account and pair it with the extension. |
| Best for straightforward encrypted file backups. | Best for sync without a desktop folder and optional revocable shared pages. |

Private backup payloads are encrypted with **AES-256-GCM** before leaving Chrome. Ordinary exports, local browser storage, and the links and titles you intentionally publish for sharing are readable.

> [!WARNING]
> Store your recovery key and pairing token securely. Losing every copy of the recovery key means you cannot decrypt your backups. Keep a separate library JSON in a secure location.

[Google Drive setup instructions →](TabHarbor/README.md#connect-google-drive) · [Privacy policy →](PRIVACY.md)

## Frequently asked questions

<details>
<summary><strong>Is Tab Harbor really free?</strong></summary>

Yes. The original project is distributed under the MIT License, and its local tab-management features require no paid subscription. Optional Google Drive and Apps Script usage is subject to Google's account storage, quotas, and service terms.

</details>

<details>
<summary><strong>Is this an official version of OneTab?</strong></summary>

No. Tab Harbor is an independent, open-source alternative, not an official OneTab product. It includes import and migration tools to help you move your saved links.

</details>

<details>
<summary><strong>Do I need Google Drive or a Google account?</strong></summary>

No. Saving, organizing, searching, restoring, and local importing/exporting work without connecting a cloud account. Google Drive backup and sync are optional.

</details>

<details>
<summary><strong>Will it close my browser tabs?</strong></summary>

By default, a normal toolbar click saves and closes eligible tabs in the active window. Choose **Keep browser tabs open** when saving, or enable the corresponding option in Preferences, to keep them open.

</details>

<details>
<summary><strong>Can I transfer all my OneTab folders and group names?</strong></summary>

The migration companion preserves the names, hierarchy, and ordering available in supported structured exports. A plain text export does not contain all of that information. Review the migration report and verify your imported collections before deleting anything.

</details>

<details>
<summary><strong>Where can I download it and how do I install it?</strong></summary>

Follow the unpacked extension instructions above to install directly in Chrome. [Download Tab Harbor 1.5.0](https://github.com/nhtofa/Tab-Harbor/releases/download/v1.5.0/tab-harbor-1.5.0.zip)

</details>

<details>
<summary><strong>How do I keep my saved tabs safe?</strong></summary>

Schedule a local or encrypted Drive backup, or download a full library JSON manually. Keep your recovery key if encrypted cloud backup is enabled. Do not remove the extension or clear its storage before backing up your library.

</details>

## Documentation & support

| Resource | Where to go |
| :--- | :--- |
| Installation and daily use | [Extension guide](TabHarbor/README.md) |
| Switching from OneTab | [Migration guide](OneTabMigration/README.md) |
| New features and changes | [Changelog](CHANGELOG.md) · [Releases](https://github.com/nhtofa/Tab-Harbor/releases) |
| Data handling and permissions | [Privacy policy](PRIVACY.md) |
| Report a bug or suggest a feature | [GitHub Issues](https://github.com/nhtofa/Tab-Harbor/issues) |
| Report a security vulnerability | [Security policy](SECURITY.md) |
| Help improve the project | [Contributing guide](CONTRIBUTING.md) |

## For developers

<details>
<summary><strong>Repository structure</strong></summary>

```text
Tab-Harbor/
├── TabHarbor/          # Chrome extension (load this folder)
│   ├── manifest.json
│   ├── google-drive/   # Optional personal Apps Script bridge
│   ├── tests/          # Extension tests
│   └── vendor/         # Third-party QR encoder and notices
├── OneTabMigration/    # Offline migration companion
│   └── tests/          # Migration tests
├── .github/            # CI, issue templates and PR template
└── LICENSE             # MIT license for original project code
```

</details>

<details>
<summary><strong>Run the automated tests</strong></summary>

Install Node.js 22 or newer. There are no npm dependencies to install.

```sh
cd TabHarbor
npm test

cd ../OneTabMigration
node --test tests/core.test.cjs
```

For manual checks, use a separate Chrome test profile and disposable URLs. Verify capture, restore, import, folder moves, Trash recovery, and optional Drive sync. Integration checks against a real Google account require your own setup.

See [CONTRIBUTING.md](CONTRIBUTING.md) for development instructions.

</details>

## License

Original project code and documentation are licensed under the [MIT License](LICENSE). The vendored QR library retains its [original notices and distribution license](THIRD_PARTY_NOTICES.md).

Tab Harbor is independent and is not affiliated with OneTab, Google, or the Chrome Web Store. OneTab is a trademark of its respective owner.

---

<div align="center">
  <img src="TabHarbor/icons/48.png" width="40" height="40" alt="" />
  <p><strong>Give your tabs a place to call home.</strong></p>
  <p><a href="https://github.com/nhtofa/Tab-Harbor/releases/download/v1.5.0/tab-harbor-1.5.0.zip">Download Tab Harbor</a> · <a href="https://github.com/nhtofa/Tab-Harbor">Star on GitHub</a> · <a href="https://github.com/nhtofa/Tab-Harbor/issues">Share feedback</a></p>
  <p>Free. Open source. Built for a less cluttered browser.</p>
</div>
