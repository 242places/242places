# Contributing to 242Places

[Français](CONTRIBUTING.fr.md) · [Home](README.md)

Contributions should make geographic data easier to use without weakening identifiers, provenance, or repeatable imports. Start with an issue for substantial behavior changes, new sources, or new formats so the use case and compatibility target are clear.

## Local setup

Use Node.js 24.18.x and npm:

```sh
npm ci
npm run check
```

The check runs TypeScript validation, behavior tests, and the build. Tests use synthetic data and temporary directories. A PostgreSQL integration test uses `DATABASE_URL` when provided; a skipped integration test is not evidence that PostgreSQL transport was verified. Never point destructive test fixtures at a production database.

The repository has a private API workspace alongside the public CLI/SDK package. Install from the repository root with the single lockfile; do not commit a separate API lockfile. To work on HTTP behavior:

```sh
npm run dev:api
npm run typecheck:api
npm run test:api
```

For the compiled server, run `npm run build:api` then `npm run start:api`. The build includes the shared core. `npm run build` and public package generation remain CLI/SDK operations. Run `npm run test:acceptance` for API/source/export parity and packed CLI isolation. See [API usage](docs/api.md) and [architecture](docs/architecture.md).

## From a fork to a pull request

The public repository opens on `main`, but contributions start from `dev`. `main` only receives releases.

1. Fork `242places/242places` on GitHub, then clone your fork and register the original repository as `upstream`:

   ```sh
   git clone https://github.com/<your-account>/242places.git
   cd 242places
   git remote add upstream https://github.com/242places/242places.git
   ```

2. Create a task branch from the original `dev`, not from your fork's `main`:

   ```sh
   git fetch upstream
   git checkout -b docs/import-guide upstream/dev
   ```

   The branch name must start with a supported prefix: `feature/`, `feat/`, `fix/`, `chore/`, `docs/`, `refactor/`, `test/` or `ci/`. A pull request from any other branch name is rejected by the `Branch policy` check.

3. Make your change, then run the applicable checks (see [Local setup](#local-setup)). `npm run check` is the minimum and already runs the API tests; add `npm run test:acceptance` when your change touches the API or exports. `npm run test:postgres` needs a local database (see [the database guide](docs/local-database.md)).

4. Push the branch to your fork:

   ```sh
   git push -u origin docs/import-guide
   ```

5. Open the pull request against the original repository, with base `242places/242places:dev` and head `<your-account>:docs/import-guide`. GitHub suggests `main` by default: change the base to `dev`. You can also open the comparison directly:

   `https://github.com/242places/242places/compare/dev...<your-account>:242places:docs/import-guide`

   Fill in the pull request template and link the issue. Use `Closes #46` or `Fixes #46` when the pull request completes the issue: `242[close]` (`.github/workflows/issue-close.yml`) closes it when the pull request is merged into `dev`, with a comment naming the pull request and the merge commit. Write the keyword as plain text just before `#46`: `242[close]` does not recognise a bold keyword, a full issue URL or `owner/repo#46`, so the issue would stay open. References shown in code, quoted lines or HTML comments are ignored too. Use `Refs #46` for partial work or when the issue still needs a check after release; the issue then stays open and is closed by hand. Request reviewers from the **Reviewers** box of the pull request; mention the maintainer in a comment if you cannot assign one. A pull request to `dev` needs two approvals before it can be merged.

6. If `dev` moves before your pull request is merged, update your branch with a merge rather than a force push:

   ```sh
   git fetch upstream
   git merge upstream/dev
   git push
   ```

Releases are separate: the maintainer opens a pull request from the original repository's `dev` to `main`. A pull request to `main` from a fork or from any branch other than `dev` is rejected.

## Branches and pull requests

- Create a focused task branch from `dev`, for example `feature/country-aliases`, `fix/csv-empty-values`, or `docs/import-guide`.
- Open working pull requests against `dev`. Release pull requests go from this repository's `dev` to `main`.
- Keep commits coherent and verified, using Conventional Commits such as `fix(csv): preserve absent optional fields`. Include the behavior and its tests together; do not commit an intentionally failing intermediate state.
- Explain the observable problem, resulting behavior, compatibility impact, and checks actually run. Link the relevant issue when one exists.
- Required checks must pass on the actual pull-request head. Do not force push protected branches, delete them, or bypass required reviews/checks.

Branch protection is enforced by repository settings; a workflow file alone is not protection. Availability and effective settings must be verified when configuring the repository.

### Automated PR checks (`242[gate]`)

Every pull request runs `.github/workflows/pr-gate.yml` (`242[gate]`), configured in `.github/scripts/pr-gate-config.json`. It posts or updates a single summary report on the pull request (or in the workflow job summary on read-only fork runs).

- **Contract failures (check fails)**:
  - **Linked issue**: pull requests to `dev` must reference an existing GitHub issue using `Refs #<number>`, `Closes #<number>`, or `Fixes #<number>` (referencing a pull request or a non-existent issue fails; `dev` -> `main` release pull requests are exempt).
  - **Template sections**: the pull request body must include non-empty `Behavior`, `Validation`, and `Compatibility` sections with real content beyond the template placeholders.
  - **Paired documentation**: modifying any file under `docs/` or paired root guides (`README`, `CONTRIBUTING`, `SECURITY`, `media/README`) requires updating both the English `.md` and French `.fr.md` files in the same pull request.
- **Non-blocking warnings**:
  - Modifying source files without adding or updating tests.
  - Functions overlapping modified diff lines that exceed the configured `maxFunctionLines` threshold (`60`), reported with `path:line`.
- **How to fix a failure**: edit the pull request description to add a valid issue reference (`Closes #<number>` when the pull request completes the issue, `Refs #<number>` otherwise) and fill all three template sections, or commit the missing EN/FR documentation counterpart and push to update the check.

## Tests before behavior changes

Write a focused test from the expected behavior or reproduced bug, run it and observe a meaningful failure, then implement and refactor with tests green. For example, an import change should demonstrate the second run leaves unchanged records untouched, not merely check that a helper was called.

Use independent expected values. Do not adjust expectations to fit a broken implementation. An import/module-missing failure only proves missing scaffolding; behavioral assertions must also distinguish a concrete wrong result. Documentation and static assets use direct checks rather than artificial tests.

For format adapters, cover stable IDs, non-ASCII names, absent versus null fields, unsupported options, output readability, cancellation, and any representation loss. Database changes need real engine semantics and a PostgreSQL integration path. Any new runtime dependency needs a concrete purpose and a license/maintenance check.

For the API, keep geographic rules in the shared catalog/query modules. Test HTTP boundaries with the existing Node test runner and `app.inject()`; retain real-server lifecycle coverage for startup/shutdown. Cover direct and descendant neighborhood relationships, invalid versus missing typed IDs, partial empty results, pagination, conditional caching and request limits. HTTP schemas must match documented resources and must not expose internal audit blobs. Verify that API dependencies and code do not enter the public CLI package, and compare API/source/export UUIDs when changing resource projection.

## Public documentation and examples

Update matching English/French guides in the same pull request. Code, API fields, CLI options, and commit subjects remain English. Keep examples executable and mark fictional data clearly. Do not advertise a format or database version that has not been verified.

Keep software and data licensing separate. Record source licenses, attribution, and revisions. Do not commit credentials, downloaded datasets, production exports, local databases, generated builds, or personal data. Private agent plans, prompts, reports, and handoffs do not belong in this repository.

## Before requesting review

Inspect the full staged diff, run the applicable checks, and remove unrelated changes. State limitations honestly, including checks that were skipped or could not run. For security-sensitive findings, follow [SECURITY.md](SECURITY.md) instead of posting exploit details in a public issue.

For local PostgreSQL/PostGIS development and integration tests, see [the database guide](docs/local-database.md).
