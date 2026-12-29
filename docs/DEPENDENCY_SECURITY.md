# Dependency security review

Reviewed on 2026-11-19 for the dependency refresh in PR #11.

The raw npm audit originally reported nine high-severity dependency records,
all rooted in GHSA-fc5q-39xc-vjpf. GitHub withdrew that advisory on November 18;
the November 19 raw audit returns zero findings. No audit threshold, package
identity, advisory exclusion or dependency version was changed to obtain that
result. Withdrawal does not demonstrate a matcher algorithm fix.

Sources: [GitHub advisory](https://github.com/advisories/GHSA-fc5q-39xc-vjpf)
and [upstream maintainer explanation](https://github.com/micromatch/picomatch/pull/235#issuecomment-6315749381).

## Reachability and remaining limitation

The installed path is a development dependency: typescript-eslint through
typescript-estree and tinyglobby/fdir to picomatch 4.0.7. ESLint uses committed
repository patterns, including `src/**/*.ts`. Ripple does not pass note text,
vault queries or plugin configuration into this Node.js matching dependency.
The production build inventory contains Three.js in the main bundle and the
four d3 libraries in its worker; the only external require is Obsidian.

Adversarial nested repeated patterns can still consume excessive CPU when
evaluated by the unmodified matcher. Do not accept untrusted glob expressions
in development automation. A future feature introducing externally supplied
globs requires a separate bounded matcher design and adversarial regression
tests. This review does not certify arbitrary glob patterns as safe.

The dependency refresh was exercised in an isolated real Obsidian profile and
synthetic vault, with 13 host checks, 64 unit tests and 12 browser fixture checks.
The acceptance record and lockfile hash are in `docs/evidence/obsidian-v0.2.json`.
Historical acceptance is retained separately. No existing user vault was opened.

## 0.4.1 review

The lockfile delta from 0.4.0 changes only the project version. The Core archive bundles the existing Markdown and YAML parser stack with notices, license texts and v1 schemas. The release checks exercise the isolated consumer, validate archive membership, and audit both installed and locked platform packages. The schema validator remains external. ZIP path, count, size, CRC and decoder checks still run before publication of a new catalog. Corrupt-backup recovery validates the complete source set and drops all handles, settings and unknown fields. Explicit confirmation creates a separate workspace. See [storage migration](WORKSPACE.md) and [validation](VALIDATION.md).

## 0.4.0 review

The runtime and development package lists and all locked dependency versions remain unchanged. TXT, HTML and bounded PDF extraction use original TypeScript under MPL-2.0 and browser primitives. No PDF runtime, OCR, network loader or executable document actions are present. The parser budgets and unsupported inputs are listed in [formats](MARKDOWN.md). Extraction runs off the UI thread. Use source-built package sizes from the release manifest for the payload comparison. Browser release checks validate the schema assets and retain the existing input allowlist and notices. CI uses pinned Node 24 action revisions while testing the application on Node 22. An isolated validation command uses jsonschema 4.25.1 outside the shipped runtime.
