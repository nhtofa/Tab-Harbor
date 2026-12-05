# Contributing to Tab Harbor

Thank you for helping make tab management better. Bug reports, accessibility improvements, documentation and focused code changes are welcome.

## Setup

1. Fork or clone the repository.
2. Use Node.js 22+ for automated tests and Chrome 120+ for manual testing.
3. Load the TabHarbor folder as an unpacked extension in a disposable Chrome profile.
4. For migration development, open OneTabMigration/index.html or the standalone HTML from your local checkout.
5. Create a focused branch and run the tests before opening a pull request.

From the repository root:

```sh
(cd TabHarbor && npm test)
node --test OneTabMigration/tests/core.test.cjs
```

The checked-in standalone migration HTML should remain consistent with the separate source files when those files change. Test both entry points. Keep sample data synthetic.

## Pull requests

- Describe the problem, solution and how to reproduce or verify it.
- Add regression tests for behavior changes; keep unrelated changes separate.
- Preserve import/export compatibility, existing extension identity, data integrity and keyboard accessibility.
- Do not add permissions, network access or dependencies without explaining why.
- Do not commit real tab exports, personal URLs, Drive credentials, recovery keys or deployment secrets.
- Preserve third-party attribution and license notices.

Contributions to original project code are submitted under the root MIT License. Only contribute material you have the right to share.
