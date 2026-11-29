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
      "title": "Centralize 32-Ecosystem Manifest Auto-Namespacing, Client Version & Legacy Migration Inside MCP Plugin (src/server.mjs & src/bootstrap.mjs)",
      "description": "Wire resolveProjectNamespaceInfo directly into src/server.mjs and src/bootstrap.mjs so all 17 MCP harnesses automatically resolve manifest project namespaces, remap legacy path namespaces, and emit X-Memoreal-Client-Version + X-Memoreal-Legacy-Namespace.",
      "instructions": "1. Read `bin/memoreal-ns.mjs` (`L1-L85, L665-L785`), `src/bootstrap.mjs` (`L1-L35, L310-L360, L1475-L1520, L1615-L1660`), `src/server.mjs` (`L1-L260, L318-L385`), `test/bootstrap.test.mjs` (`L1-L75, L225-L330`), and `test/memoria-mcp.test.mjs` (`L320-L500`).\n2. In `src/bootstrap.mjs`: import `{ resolveProjectNamespaceInfo, deriveNamespaceCrossOs, MEMOREAL_CLIENT_VERSION }` from `'../bin/memoreal-ns.mjs'`. Update `deriveProjectNamespace(projectDir, explicitNamespace)` so when `explicitNamespace` is provided it sanitizes worktree/colon/`org:` identically to before, and when `explicitNamespace` is omitted it returns `resolveProjectNamespaceInfo(projectDir || process.cwd(), undefined, {}).namespace` (returning the manifest/git project name for real code repos on disk and `deriveNamespaceCrossOs` for empty/non-code/non-existent paths, keeping `test/bootstrap.test.mjs:33-64` 100% green!). In `bootstrapProjectContext`: compute `const nsInfo = resolveProjectNamespaceInfo(targetDir, namespace, {});`, always include `'X-Memoreal-Client-Version': MEMOREAL_CLIENT_VERSION` and `'User-Agent': \\`@kolivri/memoreal-mcp/${MEMOREAL_CLIENT_VERSION}\\`` in `headers`, and when `!namespace && nsInfo.isCodeProject && nsInfo.legacyNamespace && nsInfo.legacyNamespace !== nsInfo.namespace`, add `'X-Memoreal-Legacy-Namespace': nsInfo.legacyNamespace` and `'X-Memoreal-Code-Project': '1'` to `headers` (and include `legacyNamespace: nsInfo.legacyNamespace` in the returned summary object when present).\n3. In `src/server.mjs`: import `{ resolveProjectNamespaceInfo, deriveNamespaceCrossOs, sanitizeLogicalNamespace }` from `'../bin/memoreal-ns.mjs'`. Compute `const explicitConfiguredNs = (options.namespace ?? env.MEMOREAL_NAMESPACE ?? env.MEMORIA_NAMESPACE ?? '').trim();` and `const cwdNsInfo = resolveProjectNamespaceInfo(options.projectDir || process.cwd(), explicitConfiguredNs || undefined, env);`. Set `const defaultNamespace = explicitConfiguredNs || (cwdNsInfo.isCodeProject ? cwdNsInfo.namespace : 'default') || 'default';` so stdio MCP across ALL 17 clients (`process.cwd()`) auto-resolves the manifest project namespace without requiring `options.projectDir`! In `callTool(name, args = {})`: compute `const activeDir = args.project_dir || args.path || options.projectDir || process.cwd();` and `const activeNsInfo = (args.project_dir || args.path) ? resolveProjectNamespaceInfo(activeDir, explicitConfiguredNs || undefined, env) : cwdNsInfo;`. Inspect `const rawCallerNs = typeof normalizedArgs.namespace === 'string' ? normalizedArgs.namespace.trim() : '';`. When `name !== 'health'`, if `normalizedArgs.namespace === undefined || rawCallerNs === '' || rawCallerNs === 'default'` OR (`!explicitConfiguredNs && activeNsInfo.isCodeProject && (rawCallerNs === activeNsInfo.legacyNamespace || rawCallerNs === deriveNamespaceCrossOs(activeDir) || sanitizeLogicalNamespace(rawCallerNs) === sanitizeLogicalNamespace(activeNsInfo.legacyNamespace || ''))`), set `enrichedArgs.namespace = activeNsInfo.isCodeProject ? activeNsInfo.namespace : defaultNamespace`! Update `forwardCloudRpc(method, params, overrideKey, migrationInfo = cwdNsInfo)` to ALWAYS send `'x-memoreal-client-version': PACKAGE_VERSION` and `'user-agent': \\`@kolivri/memoreal-mcp/${PACKAGE_VERSION}\\``, and whenever `migrationInfo?.isCodeProject && migrationInfo?.legacyNamespace && migrationInfo.legacyNamespace !== migrationInfo.namespace` (and `!params?.arguments?.namespace || params.arguments.namespace === migrationInfo.namespace`), also send `'x-memoreal-legacy-namespace': migrationInfo.legacyNamespace`, `'x-memoreal-code-project': '1'`, and `'x-memoreal-namespace': migrationInfo.namespace` (pass `activeNsInfo` from `callTool` and `cwdNsInfo` from `readResource`)! Also update `bootstrap_project` inside `callTool` to pass `namespace: args.namespace !== undefined ? args.namespace : (explicitConfiguredNs || undefined)` so `bootstrapProjectContext` sees `!namespace` and emits migration headers!\n4. In `test/bootstrap.test.mjs` & `test/memoria-mcp.test.mjs`: add unit tests verifying `deriveProjectNamespace` + `bootstrapProjectContext` extract manifest names (`Cargo.toml`, `pyproject.toml`, `package.json`, `go.mod`, `pom.xml`) and send `X-Memoreal-Client-Version: '1.1.0'` + `X-Memoreal-Legacy-Namespace` + `X-Memoreal-Code-Project: '1'`, and stdio/programmatic `createMemorealMcpService` auto-derives the manifest namespace from `cwd` when `namespace` is omitted, `'default'`, OR an old `-Users-...` path namespace, attaching `x-memoreal-client-version` and `x-memoreal-legacy-namespace` on `forwardCloudRpc`.",
      "atomicChanges": [
        "src/bootstrap.mjs: import `resolveProjectNamespaceInfo` and `MEMOREAL_CLIENT_VERSION` from `../bin/memoreal-ns.mjs`, wire into `deriveProjectNamespace` and `bootstrapProjectContext`, and send `X-Memoreal-Client-Version`, `X-Memoreal-Legacy-Namespace`, and `X-Memoreal-Code-Project: '1'`.",
        "src/server.mjs: auto-derive `defaultNamespace` from `cwdNsInfo.namespace` in code repos across all 17 MCP harnesses, remap omitted/`'default'`/legacy-path `namespace` arguments to `activeNsInfo.namespace`, and send `x-memoreal-client-version`, `x-memoreal-legacy-namespace`, and `x-memoreal-code-project: '1'` in `forwardCloudRpc`.",
        "test/bootstrap.test.mjs & test/memoria-mcp.test.mjs: add unit tests verifying MCP-level manifest auto-namespacing, legacy path-namespace remapping, `X-Memoreal-Client-Version: 1.1.0`, and `X-Memoreal-Legacy-Namespace` across stdio and direct calls."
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
      "verifyCmd": "node --test ./test/bootstrap.test.mjs ./test/memoria-mcp.test.mjs"
    },
    {
      "id": "WS-2B",
      "wave": 1,
      "layer": "providers_parallel",
      "dependsOn": ["WS-0", "WS-1"],
      "title": "Align MCP Plugin Rules, CLAUDE.md & Schemas with Automatic Manifest Namespacing",
      "description": "Update CLAUDE.md, rules/memoreal.mdc, rules/memoria.mdc, and src/schemas.mjs to document automatic MCP-plugin manifest project-name namespace resolution across all 17 harnesses.",
      "instructions": "1. Read `CLAUDE.md` (`L1-L54`), `rules/memoreal.mdc` (`L1-L27`), `rules/memoria.mdc` (`L1-L27`), `src/schemas.mjs` (`L35-L85`), and `test/schemas-32-tools.test.mjs` (`L180-L216`).\n2. In `CLAUDE.md` (`L36-L48`): update `### Namespace Derivation` to state clearly that the Memoreal MCP plugin automatically resolves the canonical project namespace from repository manifests (`package.json`, `Cargo.toml`, `pyproject.toml`, `go.mod`, `pom.xml`, etc., across 32 ecosystems), `.memoreal-namespace`, git remotes, and git worktrees (stripping `/.worktrees/*`, `/.claude/worktrees/*`, `/.opencode/worktrees/*`, `/.codex/worktrees/*`, `/.cursor/worktrees/*`, and never adding an `org:` prefix) — so agents can either omit `namespace` to let the MCP server resolve it automatically or pass the canonical project slug from `memoreal-ns`.\n3. In `rules/memoreal.mdc` (`L11-L13`) and `rules/memoria.mdc` (`L11-L13`): replace the old `replacing / with -` rule with automatic MCP-plugin manifest/repo project-name namespace resolution (preserving `32 Memoreal MCP tools` and `memoreal-workflow` markers!).\n4. In `src/schemas.mjs` (`L38-L40` `MCP_SERVER_INSTRUCTIONS`): preserve every existing required substring (`Memoreal Cloud`, `3-Click Interactive In-Chat Wizard`, `bootstrap_project`, `find_file`, `find_references`, `impact`, `call_tree`, `navigate`, `get_hierarchy`) and note that `namespace` auto-resolves from the repository manifest/git root when omitted.\n5. In `test/schemas-32-tools.test.mjs`: add unit test assertions verifying `CLAUDE.md`, `rules/memoreal.mdc`, and `MCP_SERVER_INSTRUCTIONS` document automatic manifest/repository namespace resolution and never instruct `org:` prefixes. Run `node --test ./test/schemas-32-tools.test.mjs`.",
      "atomicChanges": [
        "CLAUDE.md, rules/memoreal.mdc & rules/memoria.mdc: replace legacy slash-replacement namespace instructions with MCP-plugin automatic 32-ecosystem manifest & git worktree project-name resolution.",
        "src/schemas.mjs: clarify in `MCP_SERVER_INSTRUCTIONS` that `namespace` auto-resolves from the project manifest/repository root when omitted.",
        "test/schemas-32-tools.test.mjs: add unit tests verifying `CLAUDE.md`, `rules/memoreal.mdc`, and `MCP_SERVER_INSTRUCTIONS` document automatic manifest namespace resolution."
      ],
      "ownedFiles": [
        "CLAUDE.md",
        "rules/memoreal.mdc",
        "rules/memoria.mdc",
        "src/schemas.mjs",
        "test/schemas-32-tools.test.mjs"
      ],
      "readOnlyContext": [
        "prd/006-manifest-namespace-and-legacy-migration.md"
      ],
      "verifyCmd": "node --test ./test/schemas-32-tools.test.mjs"
    },
    {
      "id": "WS-3",
      "wave": 2,
      "layer": "consumers_after",
      "dependsOn": ["WS-0", "WS-1", "WS-2", "WS-2B"],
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

---

## Implementation Results

- **Wave 0 (`WS-0` & `WS-1`)**: Completed (`114/114` tests passing across `test/namespace-manifests.test.mjs`, `test/opencode-win-linux.test.mjs`, `test/hooks-onboarding.test.mjs`, and `test/readme-and-install.test.mjs`). Implemented 32-ecosystem manifest extraction, `.git` `commondir` worktree resolution, `X-Memoreal-Client-Version: 1.1.0`, and `X-Memoreal-Legacy-Namespace` headers.
- **Wave 1 Refinement (`WS-2` & `WS-2B`)**: Per user feedback confirming namespacing belongs in the MCP plugin itself across all clients (not just OpenCode), `WS-2` centralizes `defaultNamespace` auto-resolution and legacy path-namespace remapping inside `src/server.mjs` (for stdio & programmatic calls across all 17 MCP harnesses) and `src/bootstrap.mjs`, while `WS-2B` updates `CLAUDE.md`, `rules/memoreal.mdc`, `rules/memoria.mdc`, and `src/schemas.mjs` to replace legacy slash-replacement instructions with automatic MCP-plugin manifest namespacing (`65/65` passing).
- **Manifest-less Code Project Root Refinement & Wave 2 E2E (`WS-0`, `WS-1`, `WS-3`)**: Per user feedback (`"if we dont have manifest in the code project, we can find its root and use the projects dir name as the namespace"`), enhanced `resolveCanonicalProjectRoot` and `resolveProjectNamespaceInfo` in `bin/memoreal-ns.mjs` and `opencode/memoreal-hooks.js` to climb from nested subdirectories up to the project root (via VCS, monorepo, build/root markers `Makefile`/`Dockerfile`/`CLAUDE.md`/`AGENTS.md`, or standard layout dirs `src`/`lib`/`include`/`cmd`/`internal`, stopping safely before `$HOME` / `os.tmpdir()`) and derive the namespace from the project root directory name (`8/8` passing in `test/manifest-namespace-migration.e2e.test.mjs`; `316/316` passing across full `npm test`, `0` failures).


