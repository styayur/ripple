# Contributing

Web and Chrome share one index, controller and renderer registry. Keep eligibility in the controller. Test with synthetic Markdown and preserve the original Obsidian identity, commands and workspace state. Keep host code outside the browser build. For 0.4.1, check the Obsidian integration with the SDK mock and contract tests. These checks do not run the desktop client. See the [Core API](docs/INTEROP.md) and [architecture](docs/ARCHITECTURE.md) before changing public exports or workspace storage.

The retained external-adapter guidance below applies to future adapter work,
not a requirement to install any target plugin for the 0.2 modes.

Open an issue with reproducible synthetic notes, versions, query and expected
visibility. Do not upload vault secrets or credentials. Use a focused branch
and PR; do not commit built `main.js`, dependency trees or private test data.

Run `npm ci`, `npm run check`, `npm run bench` and the browser checks documented
in docs/VALIDATION.md. Preserve deterministic, threshold-monotone behavior. A scoring
change needs updated explanation and meaningful edge-case tests. All source
contributions are under MPL-2.0; retain third-party notices when applicable.

Adapters need immutable snapshots and a documented, versioned, consumer-owned
temporary visibility layer. Read the compatibility audit first. Do not patch
renderers, edit installed plugins, hide external DOM nodes or change user
settings to make tests pass. Report source/Mock/live results separately. An API
version guard is necessary but is not evidence of live compatibility.

Use [validation](docs/VALIDATION.md) for commands and evidence. Run `npm run test:standalone` against the packaged ZIPs. Browser CI uses a real persistent Chromium profile. Check native GitHub Rulesets and current PR and main CI, the matching numeric tag, licenses, release files, Pages and downloaded hashes. Never replace historical release assets or tags.
