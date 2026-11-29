# 006 — PRD: 32-Ecosystem Manifest Project-Name Namespace Resolver & Backward-Compatible Old-Memory Migration Client (`@kolivri/memoreal-mcp` v1.1.0)

Today: 2026-11-29
**Status**: Approved Architecture & Workstream Manifest
**Repository**: `memoria-mcp` (`@kolivri/memoreal-mcp`)
**Worktree**: `/Users/stasarshanski/Projects/Kolivri/memoria-mcp/.worktrees/feat-manifest-namespace-migration`
**Branch**: `feat/manifest-namespace-migration`

---

## Pre-Design Checkpoint

1. **Fields & config schemas verified**:
   - `bin/memoreal-ns.mjs` (`lines 1-32`) currently exports `deriveNamespaceCrossOs(rawPath)` doing pure string slash/colon replacement without inspecting project manifests or `.git` `commondir` worktree pointers.
   - `src/bootstrap.mjs` (`lines 325-349, 1450-1548`) exports `deriveProjectNamespace(projectDir, explicitNamespace)` and `bootstrapProjectContext(...)` posting to `/v1/memories/import` and `/v1/memories/batch`.
   - `src/server.mjs` (`lines 58-63, 83-103, 194-198`) sets `defaultNamespace` to `'default'` when `MEMOREAL_NAMESPACE` is unset and forwards JSON-RPC requests via `forwardCloudRpc` to `${apiUrl}/v1/mcp`.
   - `opencode/memoreal-hooks.js` (`lines 80-89, 195-245`) is a standalone zero-relative-import ESM plugin copied to `~/.config/opencode/plugins/memoreal-hooks.js` that calls `/v1/memories/context`.
   - Verified in `memoria-cloud-access/schema.sql` (`lines 99-112`): `cloud_memories` has `id CHAR(36) PRIMARY KEY` and non-unique `INDEX idx_cm_org_ns (org_id, namespace, created_at)`, allowing zero-DDL server-side `UPDATE cloud_memories SET namespace = ? WHERE org_id = ? AND namespace = ?`.
2. **States & enum constraints verified**:
   - Logical namespaces must never start with `org:` (`cloud-v1.js:98`), must preserve `wing:*` specialist namespaces, and must stay `<= 128` chars so `org:<64-char-slug>:<128-char-ns>` fits comfortably inside `VARCHAR(255)`.
3. **Referenced functions verified**:
   - Verified `deriveNamespaceCrossOs` (`bin/memoreal-ns.mjs:5`), `deriveProjectNamespace` (`src/bootstrap.mjs:325`), `forwardCloudRpc` (`src/server.mjs:83`), `deriveNamespace` & `fetchSessionStartContext` (`opencode/memoreal-hooks.js:80, 195`), and all callers in `test/bootstrap.test.mjs`, `test/hooks-onboarding.test.mjs`, `test/opencode-win-linux.test.mjs`, and `test/wizard-unit.test.mjs`.
4. **Concrete `file#symbol` references**: Every workstream cites exact file paths, function names, and line ranges.
5. **Complete lifecycle traced end-to-end**:
   - When an upgraded client runs inside a code/project directory (`isCodeProject === true`), `resolveProjectNamespaceInfo(dir, explicitNs)` walks up to the canonical repository/monorepo root (following `.git` file `commondir` for both internal and external git worktrees), extracts the canonical project name across 32 ecosystems (60+ manifests, filtering generic starter names like `"app"` / `"root"` / `"laravel-laravel"` and falling back to `.git/config` `[remote "origin"]` repo slug or repo root directory slug), computes `legacyNamespace = deriveNamespaceCrossOs(canonicalRoot)` (the old directory-path namespace where pre-upgrade memories live), and sends `X-Memoreal-Legacy-Namespace: <legacyNamespace>` + `X-Memoreal-Code-Project: 1` on `/v1/mcp`, `/v1/memories/context`, `/v1/memories/import`, and `/v1/memories/batch` — enabling the Cloud server to atomically rename all old memories into the new namespace in **0 extra HTTP round-trips** before serving Turn 1! Non-code scratch directories (`isCodeProject === false`) keep their directory-path namespace untouched with `legacyNamespace: null`.
6. **Callers & consumers checked**:
   - Synthetic non-existent path strings in unit tests (`'/Users/alice/projects/myapp/.worktrees/feat-login'`, `'C:\\Users\\alice\\repo\\'`) have no manifest on disk (`isCodeProject === false`) and continue returning `'-Users-alice-projects-myapp'` / `'C-Users-alice-repo'`, preserving 100% of existing path tests.

---

### Problem Solver Decision Record

- **Broken Assumption & Escape Altitude $L^*$**: Shatters the assumption that repository identity is bound to a developer's local filesystem mount path (`-Users-alice-...` vs `C-Users-bob-...`) or that migrating old memories requires a separate multi-RTT CLI migration command (`L20` Conservation Law: piggybacking `X-Memoreal-Legacy-Namespace` + `X-Memoreal-Code-Project: 1` on the first normal Cloud request achieves **0 extra RTTs** and migrates old memories *before* Turn-1 recall executes).
- **Concept-Tree Occam Prune**: Pruned external TOML/XML/YAML npm parser packages in favor of bounded, section-scoped zero-dependency extractors (`parseJsonc`, `readTomlKeyInSections`, `<parent>`-stripped Maven `pom.xml`, Zig `.zon` enum-literal parser, `.git` `commondir` reader).
- **Unified Concept Set (Speed & Reliability)**: Fuse **Zero-Subprocess Canonical Root + 32-Ecosystem Manifest Extractor (`resolveProjectNamespaceInfo`)** with **Zero-RTT Header-Driven Old-Memory Namespace Rename (`X-Memoreal-Legacy-Namespace`)**, unifying macOS, Linux, Windows, WSL, git worktrees, CI, and multi-developer teams onto 1 canonical project namespace ($K \to 1$).
- **Rejected Epicycle & Solution Occam Delta**: $\Delta\text{npm dependencies} = 0$, $\Delta\text{new src files} = 0$ (consolidates directly into `bin/memoreal-ns.mjs`, already shipped in `package.json#files` and copied to `~/.memoreal/bin/`).
- **Chosen Mechanism**: Rung 2/3 deterministic manifest + `.git/commondir` parser + idempotent header-triggered server `UPDATE`.
- **Codebase Consolidation**: `bin/memoreal-ns.mjs` serves as the shared zero-dependency module imported by `bin/memoreal-hook.mjs`, `src/bootstrap.mjs`, and `src/server.mjs` (with standalone helper parity in single-file `opencode/memoreal-hooks.js` and `bin/memoreal-ns` delegating to `node memoreal-ns.mjs` when `node` is available).
- **Verification Proof Contract**:
  - Repro Command: `node --test ./test/namespace-manifests.test.mjs ./test/manifest-namespace-migration.e2e.test.mjs`
  - Invariant Assertion: Extracts exact normalized project names across all 32 ecosystems (60+ manifests) while avoiding `[dependencies]`/`<parent>`/`.target()`/`/v2` traps; resolves external git worktrees via `.git` `commondir`; emits `X-Memoreal-Legacy-Namespace` + `X-Memoreal-Code-Project: 1` ONLY for code projects when `legacyNamespace !== namespace`; leaves non-code directories untouched.
  - Regression Suite: `npm test`

---

## Questions & Answers

- **Q1: What happens when a user has a generic starter manifest name like `"name": "app"`, `"name": "server"`, or `"laravel/laravel"`?**
  - **A1**: `GENERIC_MANIFEST_NAMES` filters boilerplate starter names (`app`, `my-app`, `vite-project`, `server`, `client`, `api`, `web`, `frontend`, `backend`, `root`, `monorepo`, `workspace`, `main`, `__main__`, `laravel-laravel`, `symfony-skeleton`, `example`, `starter`, `template`) so they automatically fall through to `.git/config` `[remote "origin"]` slug (e.g. `acme-billing-api`) or canonical repository directory name, preventing cross-project collisions within an organization.

---

## Verification Criteria

1. `resolveProjectNamespaceInfo` extracts accurate normalized namespaces (`<= 128` chars, zero `org:` prefix, zero `:` characters except reserved `wing:*`) across all 32 ecosystems / 60+ manifest formats, `.memoreal-namespace`, `.git` `commondir` worktrees, monorepo workspace boundaries, and `.git/config` `origin` remotes.
2. When `isCodeProject === true` and `legacyNamespace !== namespace`, `bin/memoreal-hook.mjs`, `opencode/memoreal-hooks.js`, `bootstrapProjectContext`, and `src/server.mjs#forwardCloudRpc` attach `X-Memoreal-Legacy-Namespace: <legacyNamespace>` and `X-Memoreal-Code-Project: 1` (while non-code directories emit `isCodeProject: false` and do NOT send migration headers).
3. `bin/memoreal-ns` delegates to `node "$(dirname "$0")/memoreal-ns.mjs"` when `node` and `memoreal-ns.mjs` are present (with POSIX `sh` fallback), and `npm test` passes 100% (`0` failures).

---

## Workstream Manifest

```json
{
  "prdId": "006-manifest-namespace-and-legacy-migration",
  "worktreePath": "/Users/stasarshanski/Projects/Kolivri/memoria-mcp/.worktrees/feat-manifest-namespace-migration",
  "openQuestions": 0,
  "integrationVerifyCmd": "npm test",
  "workstreams": [
    {
      "id": "WS-0",
      "wave": 0,
      "layer": "architecture_base",
      "dependsOn": [],
      "title": "Implement 32-Ecosystem Manifest & Git Worktree Namespace Resolver in bin/memoreal-ns.mjs, bin/memoreal-ns & bin/memoreal-hook.mjs",
      "description": "Upgrade bin/memoreal-ns.mjs with 32-ecosystem manifest project-name extraction, .git commondir worktree resolution, and legacyNamespace output, wire migration headers in bin/memoreal-hook.mjs, and delegate bin/memoreal-ns to Node.",
      "instructions": "1. Read `bin/memoreal-ns.mjs` (`L1-L32`), `bin/memoreal-ns` (`L1-L15`), `bin/memoria-ns` (`L1-L20`), `bin/memoreal-hook.mjs` (`L210-L275`), and `test/hooks-onboarding.test.mjs` (`L1140-L1445`).\n2. In `bin/memoreal-ns.mjs`: keep `deriveNamespaceCrossOs(rawPath = process.cwd())` 100% intact for pure path-string conversion. Add bounded fd file reader `readSmallText(filePath, maxBytes = 65536)` (`fs.lstatSync` rejecting symlinks, `fs.openSync`/`fs.readSync`), `sanitizeLogicalNamespace(raw)` (preserving `/^wing:[a-z0-9_-]+$/`, stripping `^(?:[:/]*org:)+`, converting `@scope/pkg` -> `scope-pkg`, normalizing non-`[A-Za-z0-9._-]` runs to `-`, lowercasing manifest/git slugs, and capping at 128 chars via `119 + '-' + sha256_8hex`), zero-subprocess `resolveCanonicalProjectRoot(startDir)` (stripping `/.worktrees`, `/.claude/worktrees`, `/.opencode/worktrees`, `/.codex/worktrees`, `/.cursor/worktrees`; walking ancestors for `.git` dir or `.git` file `gitdir:` + `commondir` to resolve external worktrees back to the main repo root; walking ancestors for outermost monorepo workspace markers `pnpm-workspace.yaml`, `nx.json`, `turbo.json`, `lerna.json`, `rush.json`, `go.work`, `settings.gradle`, `settings.gradle.kts`, `cabal.project`, `stack.yaml`, `MODULE.bazel`, `pants.toml`, `.moon/workspace.yml`, `*.slnx`, `*.sln`, or `Cargo.toml` with `[workspace]`), `extractManifestProjectName(rootDir)` covering all 32 ecosystems (`package.json`, `deno.json`/`deno.jsonc`, `jsr.json`/`jsr.jsonc`, `Cargo.toml` `[package].name`, `pyproject.toml` `[project].name`/`[tool.poetry].name`/`[tool.flit.metadata].module`, `setup.cfg` `[metadata].name`, `setup.py` `setup(name='...')`, `go.mod` `module` stripping `/v2..vN` & leading domain with `.`, `settings.gradle(.kts)` `rootProject.name`, `build.gradle(.kts)` `applicationId`/`namespace`/`archivesBaseName`, `pom.xml` `<artifactId>` after stripping `<!--...-->` & `<parent>`/`<build>`/`<dependencies>`/`<dependencyManagement>`/`<profiles>`/`<reporting>`, `module.yaml` with `product:`, `build.sbt` `val root` or top-level `name :=`, `*.slnx`/`*.sln`/`*.csproj`/`*.fsproj`/`*.vbproj` `<PackageId>`/`<AssemblyName>` or non-Tests stem, `CMakeLists.txt` `project(Name)`, `meson.build` `project('name')`, `vcpkg.json`, `conanfile.py`, `MODULE.bazel`/`WORKSPACE*`, `xmake.lua` `set_project`, `Package.swift` `Package(name:)` anchored, `*.podspec`, `pubspec.yaml` col-0 `^name:`, `composer.json`, `*.gemspec` & Rails `config/application.rb`, `mix.exs` `app: :atom` or `defmodule X.MixProject`, `src/*.app.src` & `rebar.config`, `*.cabal` & `package.yaml`, `dune-project` & `*.opam`, `project.clj` & `deps.edn`, `build.zig.zon` before `.dependencies` supporting `.name = \"pkg\"` / `.pkg` / `.@\"pkg\"`, `*.nimble` stem, `Project.toml`/`JuliaProject.toml` root `name`, R `DESCRIPTION` with `Version:`/`Title:` + `Package:`, `*.rockspec` `package =`, `META.json`/`dist.ini`/`Makefile.PL`, `gleam.toml`, `shard.yml`, `v.mod`, `dub.json`, `elm.json`, `Chart.yaml`, `skaffold.yaml`, `galaxy.yml`), `extractGitRemoteSlug(commonGitDir)` reading `[remote \"origin\"]` `url =` from `<commonGitDir>/config`, `GENERIC_MANIFEST_NAMES` filter, and export `resolveProjectNamespaceInfo(rawPath = process.cwd(), explicitNamespace, env = process.env)` returning `{ namespace, legacyNamespace, isCodeProject, canonicalRoot, source }` (Priority: explicitNamespace -> `.memoreal-namespace` -> `env.MEMOREAL_NAMESPACE`/`MEMORIA_NAMESPACE` if non-empty & `!== 'default'` -> non-generic manifest name -> git remote `origin` slug -> non-generic repo dir basename when `.git`/code markers exist -> `deriveNamespaceCrossOs(canonicalRoot)` when non-code or non-existent path!). Support `--json` flag in CLI direct execution (`node memoreal-ns.mjs --json [path]`).\n3. In `bin/memoreal-ns` & `bin/memoria-ns`: if an explicit path argument `$1` is NOT passed (or `$1` exists on disk as a directory) AND `command -v node >/dev/null 2>&1` AND `[ -f \"$(dirname \"$0\")/memoreal-ns.mjs\" ]`, `exec node \"$(dirname \"$0\")/memoreal-ns.mjs\" \"$@\"`; otherwise fall back to the existing POSIX `sh` path logic so synthetic non-existent test arguments like `/Users/alice/app/.codex/worktrees/feat-1` continue returning `-Users-alice-app`!\n4. In `bin/memoreal-hook.mjs` (`L213-L260`): call `resolveProjectNamespaceInfo(process.cwd())` to obtain `{ namespace: ns, legacyNamespace, isCodeProject }`, and when `isCodeProject && legacyNamespace && legacyNamespace !== ns`, include `'X-Memoreal-Legacy-Namespace': legacyNamespace` and `'X-Memoreal-Code-Project': '1'` in `POST ${apiUrl}/v1/memories/context` headers (and JSON body `legacy_namespace: legacyNamespace`).\n5. Create `test/namespace-manifests.test.mjs` testing all 32 manifest formats, `.parent` Maven trap, Cargo `[[bin]]` trap, Go `/v2` trap, Zig `.zon` enum literal, SwiftPM `Package(name:)` vs `.target(name:)`, external `.git` `commondir` worktree, monorepo `pnpm-workspace.yaml` root, `GENERIC_MANIFEST_NAMES` fallback to git remote `origin`, and non-code directory `isCodeProject: false`; and update `test/hooks-onboarding.test.mjs` (`L1283+`) so `expectedNs` matches `resolveProjectNamespaceInfo(process.cwd()).namespace` (`kolivri-memoreal-mcp`) and verifies `X-Memoreal-Legacy-Namespace` header delivery.",
      "atomicChanges": [
        "bin/memoreal-ns.mjs: add `sanitizeLogicalNamespace`, `resolveCanonicalProjectRoot` (`.git` `commondir` external worktree + monorepo root markers), `extractManifestProjectName` (32 ecosystems / 60+ manifests), `extractGitRemoteSlug`, and `resolveProjectNamespaceInfo(rawPath, explicitNamespace, env)` returning `{ namespace, legacyNamespace, isCodeProject, canonicalRoot, source }` while keeping `deriveNamespaceCrossOs` intact.",
        "bin/memoreal-ns & bin/memoria-ns: delegate to `node \"$(dirname \"$0\")/memoreal-ns.mjs\" \"$@\"` when the target directory exists on disk and `node` + `memoreal-ns.mjs` are present, preserving POSIX `sh` fallback for non-existent path strings.",
        "bin/memoreal-hook.mjs (L213-L260): resolve `{ namespace, legacyNamespace, isCodeProject }` via `resolveProjectNamespaceInfo(process.cwd())` and send `X-Memoreal-Legacy-Namespace` + `X-Memoreal-Code-Project: '1'` on `/v1/memories/context` when `isCodeProject && legacyNamespace !== namespace`.",
        "test/namespace-manifests.test.mjs & test/hooks-onboarding.test.mjs: build unit tests covering all 32 manifest ecosystems, `.git` `commondir` worktrees, monorepo boundaries, generic-name fallback, non-code scratch directories, and `X-Memoreal-Legacy-Namespace` header transmission."
      ],
      "ownedFiles": [
        "bin/memoreal-ns.mjs",
        "bin/memoreal-ns",
        "bin/memoria-ns",
        "bin/memoreal-hook.mjs",
        "test/namespace-manifests.test.mjs"
      ],
      "readOnlyContext": [
        "prd/006-manifest-namespace-and-legacy-migration.md"
      ],
      "verifyCmd": "node --test ./test/namespace-manifests.test.mjs ./test/readme-and-install.test.mjs"
    },
    {
      "id": "WS-1",
      "wave": 0,
      "layer": "architecture_base",
      "dependsOn": [],
      "title": "Standalone Manifest Namespace & Legacy-Migration Headers in opencode/memoreal-hooks.js & test/hooks-onboarding.test.mjs",
      "description": "Add standalone manifest/git namespace extraction and X-Memoreal-Legacy-Namespace migration headers to opencode/memoreal-hooks.js while keeping zero relative imports.",
      "instructions": "1. Read `opencode/memoreal-hooks.js` (`L75-L260`), `test/opencode-win-linux.test.mjs`, and `test/hooks-onboarding.test.mjs` (`L525-L820`, `L1280-L1445`).\n2. In `opencode/memoreal-hooks.js`: remember this file is copied standalone to `~/.config/opencode/plugins/memoreal-hooks.js` and MUST NOT add relative imports to `../bin/` or `../src/`! Keep `derivePathNamespace(cwd)` for raw non-existent path strings, and add standalone `resolveOpenCodeNamespaceInfo(cwd)` (walking ancestors for `.git` `commondir` worktree root & monorepo root, extracting manifest project name across `package.json`, `deno.json*`, `jsr.json*`, `Cargo.toml` `[package]`, `pyproject.toml` `[project]`/`[tool.poetry]`, `setup.cfg`/`setup.py`, `go.mod`, `settings.gradle*`, `pom.xml` `<parent>`-stripped, `*.sln`/`*.slnx`/`*.*proj`, `CMakeLists.txt`, `meson.build`, `Package.swift`, `pubspec.yaml`, `composer.json`, `*.gemspec`, `mix.exs`, `*.cabal`, `dune-project`, `project.clj`, `build.zig.zon`, `*.nimble`, `Project.toml`, `DESCRIPTION`, `Chart.yaml` + `.git/config` `origin` fallback when on-disk files exist, returning `{ namespace, legacyNamespace, isCodeProject }`, and returning `{ namespace: derivePathNamespace(cwd), legacyNamespace: null, isCodeProject: false }` when `cwd` does not exist on disk or has no code/manifest/git markers!). Export `resolveOpenCodeNamespaceInfo` and update `deriveNamespace(cwd)` to return `resolveOpenCodeNamespaceInfo(cwd).namespace`.\n3. In `opencode/memoreal-hooks.js#fetchSessionStartContext`: compute `const nsInfo = resolveOpenCodeNamespaceInfo(cwd);` and when `nsInfo.isCodeProject && nsInfo.legacyNamespace && nsInfo.legacyNamespace !== nsInfo.namespace`, include `'X-Memoreal-Legacy-Namespace': nsInfo.legacyNamespace` and `'X-Memoreal-Code-Project': '1'` headers (plus `legacy_namespace: nsInfo.legacyNamespace` in the POST JSON body) on `POST ${apiUrl}/v1/memories/context`.\n4. Update `test/hooks-onboarding.test.mjs` (`L533, L690, L712, L737, L1283` where `process.cwd()` is the real `memoria-mcp` repo!) so `hooks.json` with installed `memoreal-ns` / `memoreal-hook.mjs` expects `'kolivri-memoreal-mcp'` (while `L583` `without bin/memoreal-ns` keeps testing the raw `sh` `PWD` fallback!), and add unit tests in `test/opencode-win-linux.test.mjs` verifying `opencode/memoreal-hooks.js` extracts manifest project names on real temp repos and sends `X-Memoreal-Legacy-Namespace` + `X-Memoreal-Code-Project: '1'` on `fetchSessionStartContext` while keeping synthetic non-existent paths returning path slugs.",
      "atomicChanges": [
        "opencode/memoreal-hooks.js: implement zero-relative-import `resolveOpenCodeNamespaceInfo(cwd)` supporting `.git` `commondir` worktrees, polyglot manifests, `.git/config` `origin` fallback, and non-code path fallback, updating `deriveNamespace(cwd)`.",
        "opencode/memoreal-hooks.js#fetchSessionStartContext: attach `X-Memoreal-Legacy-Namespace` and `X-Memoreal-Code-Project: '1'` headers + `legacy_namespace` body field when `isCodeProject && legacyNamespace !== namespace`.",
        "test/opencode-win-linux.test.mjs & test/hooks-onboarding.test.mjs: add unit tests verifying manifest project-name derivation and `X-Memoreal-Legacy-Namespace` header transmission, and align `process.cwd()` hook assertions in `test/hooks-onboarding.test.mjs` with `'kolivri-memoreal-mcp'`."
      ],
      "ownedFiles": [
        "opencode/memoreal-hooks.js",
        "test/opencode-win-linux.test.mjs",
        "test/hooks-onboarding.test.mjs"
      ],
      "readOnlyContext": [
        "prd/006-manifest-namespace-and-legacy-migration.md",
        "hooks/hooks.json"
      ],
      "verifyCmd": "node --test ./test/opencode-win-linux.test.mjs"
    },
    {
      "id": "WS-2",
      "wave": 1,
      "layer": "providers_parallel",
      "dependsOn": ["WS-0", "WS-1"],
      "title": "Wire 32-Ecosystem Namespace Resolver & Legacy Migration Headers into src/bootstrap.mjs & src/server.mjs",
      "description": "Integrate resolveProjectNamespaceInfo into deriveProjectNamespace, bootstrapProjectContext, and createMemorealMcpService#forwardCloudRpc with legacy namespace migration headers.",
      "instructions": "1. Read `bin/memoreal-ns.mjs` (read-only context), `src/bootstrap.mjs` (`L1-L35, L310-L360, L1450-L1555`), `src/server.mjs` (`L1-L115, L160-L225`), `test/bootstrap.test.mjs` (`L1-L75, L225-L330`), and `test/memoria-mcp.test.mjs` (`L1-L150`).\n2. In `src/bootstrap.mjs`: import `{ resolveProjectNamespaceInfo, deriveNamespaceCrossOs }` from `'../bin/memoreal-ns.mjs'`. Update `deriveProjectNamespace(projectDir, explicitNamespace)` so when `explicitNamespace` is provided it sanitizes worktree/colon/`org:` identically to before, and when `explicitNamespace` is omitted it returns `resolveProjectNamespaceInfo(projectDir || process.cwd()).namespace` (which returns the manifest/git project name for real code repos on disk and falls back to `deriveNamespaceCrossOs` for empty/non-code/non-existent paths, keeping `test/bootstrap.test.mjs:33-64` 100% green!). In `bootstrapProjectContext`: compute `const nsInfo = resolveProjectNamespaceInfo(targetDir, namespace);` and when `!namespace && nsInfo.isCodeProject && nsInfo.legacyNamespace && nsInfo.legacyNamespace !== nsInfo.namespace`, add `'X-Memoreal-Legacy-Namespace': nsInfo.legacyNamespace` and `'X-Memoreal-Code-Project': '1'` to `headers` (and expose `legacyNamespace: nsInfo.legacyNamespace` in the returned summary object when present).\n3. In `src/server.mjs`: import `{ resolveProjectNamespaceInfo }` from `'../bin/memoreal-ns.mjs'`. Compute `const cwdNsInfo = resolveProjectNamespaceInfo(options.projectDir || process.cwd(), options.namespace ?? env.MEMOREAL_NAMESPACE ?? env.MEMORIA_NAMESPACE, env);`. Keep `defaultNamespace` equal to `(options.namespace ?? env.MEMOREAL_NAMESPACE ?? env.MEMORIA_NAMESPACE ?? (options.projectDir ? cwdNsInfo.namespace : 'default')).trim() || 'default'` so existing `test/memoria-mcp.test.mjs` tests without `options.projectDir` that expect `'default'` stay 100% unchanged, AND in `forwardCloudRpc(method, params, overrideKey, extraHeaders = {})` automatically attach `'x-memoreal-legacy-namespace': migrationLegacyNs` + `'x-memoreal-code-project': '1'` whenever the target `params?.arguments?.namespace` (or `cwdNsInfo.namespace`) matches the local code project's manifest namespace (`cwdNsInfo.isCodeProject && cwdNsInfo.legacyNamespace && cwdNsInfo.legacyNamespace !== targetNs`)!\n4. In `test/bootstrap.test.mjs` & `test/memoria-mcp.test.mjs`: add unit tests verifying `deriveProjectNamespace` + `bootstrapProjectContext` extract manifest names (`Cargo.toml`, `pyproject.toml`, `package.json`, `go.mod`, `pom.xml`) and send `X-Memoreal-Legacy-Namespace` + `X-Memoreal-Code-Project: '1'`, and `createMemorealMcpService({ projectDir })` auto-derives the manifest namespace and attaches `x-memoreal-legacy-namespace` on `forwardCloudRpc`.",
      "atomicChanges": [
        "src/bootstrap.mjs: import `resolveProjectNamespaceInfo` from `../bin/memoreal-ns.mjs`, wire into `deriveProjectNamespace` and `bootstrapProjectContext`, and attach `X-Memoreal-Legacy-Namespace` + `X-Memoreal-Code-Project: '1'` headers when migrating a code project's legacy directory namespace.",
        "src/server.mjs: import `resolveProjectNamespaceInfo`, auto-derive `defaultNamespace` when `options.projectDir` is provided (or match `cwdNsInfo.namespace`), and send `x-memoreal-legacy-namespace` + `x-memoreal-code-project: '1'` in `forwardCloudRpc` when connecting from a code project.",
        "test/bootstrap.test.mjs & test/memoria-mcp.test.mjs: add unit tests verifying manifest project-name derivation across Rust/Python/Go/Java/Node and `X-Memoreal-Legacy-Namespace` header emission across `bootstrapProjectContext` and `createMemorealMcpService`."
      ],
      "ownedFiles": [
        "src/bootstrap.mjs",
        "src/server.mjs",
        "test/bootstrap.test.mjs",
        "test/memoria-mcp.test.mjs"
      ],
      "readOnlyContext": [
        "prd/006-manifest-namespace-and-legacy-migration.md",
        "bin/memoreal-ns.mjs"
      ],
      "verifyCmd": "node --test ./test/bootstrap.test.mjs ./test/memoria-mcp.test.mjs ./test/hooks-onboarding.test.mjs"
    },
    {
      "id": "WS-3",
      "wave": 2,
      "layer": "consumers_after",
      "dependsOn": ["WS-0", "WS-1", "WS-2"],
      "title": "End-to-End Old-Memory Namespace Rename Migration & 32-Ecosystem Client Suite (test/manifest-namespace-migration.e2e.test.mjs)",
      "description": "Verify end-to-end across stdio MCP, CLI hooks, OpenCode plugin, and a stateful mock Cloud server that old directory-path memories are renamed in-place to the new manifest namespace upon client connect.",
      "instructions": "1. Read `bin/memoreal-ns.mjs`, `bin/memoreal-hook.mjs`, `opencode/memoreal-hooks.js`, `src/bootstrap.mjs`, and `src/server.mjs` as read-only context.\n2. Create `test/manifest-namespace-migration.e2e.test.mjs` implementing a stateful in-process HTTP Cloud server (`cloudMemories` array with `{ id, orgId, namespace, content }`) that inspects `req.headers['x-memoreal-legacy-namespace']` and `req.headers['x-memoreal-code-project'] === '1'` and renames matching `orgId` memories from `legacyNs` to the request's `namespace` before serving `/v1/mcp`, `/v1/memories/context`, `/v1/memories/import`, and `/v1/memories/batch`.\n3. Exercise end-to-end: (a) pre-seed old memories under legacy path namespace (e.g. `-tmp-...-billing-rs` for a Rust `Cargo.toml` `[package] name = \"kolivri-billing\"` repo, and a Python `pyproject.toml` `[project] name = \"voice-agent\"` repo, plus an external git worktree `.git` `commondir` checkout), (b) connect via `bin/memoreal-hook.mjs SessionStart`, `opencode/memoreal-hooks.js#fetchSessionStartContext`, `createMemorealMcpService` `build_context`/`recall_memories`, and `bootstrapProjectContext`, asserting all pre-existing old memories are automatically renamed to `'kolivri-billing'` / `'voice-agent'` and returned on Turn 1 with zero lost memories, and (c) verify a non-code scratch folder (`no manifest / no .git / no source files`) keeps its path namespace without sending `X-Memoreal-Code-Project: 1`.\n4. Run `node --test ./test/manifest-namespace-migration.e2e.test.mjs` and confirm 100% pass.",
      "atomicChanges": [
        "test/manifest-namespace-migration.e2e.test.mjs: create end-to-end flow suite with a stateful mock Cloud server proving old directory-namespace memories are automatically renamed into the manifest namespace on Turn 1 across `memoreal-hook.mjs`, `opencode/memoreal-hooks.js`, `createMemorealMcpService`, `bootstrapProjectContext`, and external git worktrees, while non-code folders remain untouched."
      ],
      "ownedFiles": [
        "test/manifest-namespace-migration.e2e.test.mjs"
      ],
      "readOnlyContext": [
        "prd/006-manifest-namespace-and-legacy-migration.md",
        "bin/memoreal-ns.mjs",
        "bin/memoreal-hook.mjs",
        "opencode/memoreal-hooks.js",
        "src/bootstrap.mjs",
        "src/server.mjs"
      ],
      "verifyCmd": "node --test ./test/manifest-namespace-migration.e2e.test.mjs"
    }
  ]
}
```
