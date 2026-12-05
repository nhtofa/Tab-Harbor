# Changelog

Notable user-facing changes are recorded here. Version numbers follow the Tab Harbor extension manifest.

## [1.3.2](https://github.com/nhtofa/Tab-Harbor/releases/tag/v1.3.2)

- Drive setup now keeps the pairing token out of execution logs. Existing Drive users can update their Apps Script deployment and rotate the token by following the extension’s setup guide.
- Shared pages skip web addresses containing embedded usernames or passwords.

## [1.3.1](https://github.com/nhtofa/extensions/commit/f3336838856b177b2ce8cb24ed6214ff07282cf3)

- Added the offline OneTab migration companion with supported text, bookmarks HTML and local snapshot conversion, previews, duplicate review and verification.
- Added migration documentation and automated core/browser test fixtures.
- Kept migration separate from the extension; no new extension permissions.

## [1.3.0](https://github.com/nhtofa/extensions/commit/bc5ad3d522d3cd3f437ff8a8d7ab6aa197777545)

- Initial repository snapshot of the Manifest V3 extension.
- Drag-and-drop organization of tabs, groups and folders; keyboard and touch move controls.
- External link drops, import-file previews and undo for moves.
- Includes earlier local library, search, duplicate handling, backup and optional Drive sync features.
