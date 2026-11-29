<!-- memoreal:start -->
## Memoreal Long-Term Memory (32 MCP Tools)

This session has Memoreal MCP tools available. Use them to access deterministic long-term memory, cross-session recall, and code intelligence across sessions.

### Always Try Memoreal First

- **Turn-1 Cold Start**: Call `bootstrap_project` on Turn 1 of an unindexed repository to extract docs (`CLAUDE.md`, `AGENTS.md`, `README.md`) and up to 150 code symbols into Memoreal Cloud.
- **Finding context**: Call `build_context` with the canonical namespace and a query describing what you need. This returns token-budgeted context from all previous sessions, tasks, plans, and decisions.
- **Recalling past work**: Use `recall_memories` before assuming you don't have context.
- **Exploring code & symbols**: Try `search_code`, `explain_code`, and `find_file` before reading files directly.
- **Before changing a shared symbol**: Call `find_references` to get every workspace call-site, `impact` for blast radius, and `call_tree` (`direction: 'in' | 'out'`) to trace call paths.
- **Orienting in a project**: Use `navigate` (zoom/peek cursor walk) and `get_hierarchy` (ancestor & descendant tree) to inspect project structure coarse-to-fine before bulk file reads.
- **Architecture & quality**: Use `implementors` to locate interface implementations, `dead_code` to detect unreferenced code, and `test_gaps` to uncover missing coverage.
- **Changes, risk & diagnostics**: Use `diff_risk` to evaluate change risk, `downstream_effects` for cascading impacts, `root_cause` for error traces, `trace_provenance` for symbol evolution, `explain_diff` for git diff review, and `explain_error` for runtime/compiler diagnostics.
- **Safe refactoring**: Use `rename` to compute a comprehensive, safe symbol rename plan across all definitions and call-sites.
- **Multi-agent collaboration**: Use `list_agent_wings` and `handoff_to_agent` for structured handoffs between specialized wings (`architect`, `reviewer`, `qa`, `security`, `ops`).
- **Account & setup**: Use `connect_account` for in-chat 3-click authentication setup.
- **Storing & pruning knowledge**: Use `encode_memory` or `batch_encode` for durable decisions and bug root causes, `feedback` to adjust salience, and `forget_memory` or `delete_by_context` to remove obsolete memories.

### Hierarchical Navigation — use it before bulk file reads

Indexed namespaces (e.g. `code/{project}`) are a containment map: **project → directory → file → definition → chunk**, every node carrying a one-line note (a directory rolls up its files/defs; a function carries its signature + doc). When you need to understand structure — "how is this project laid out", "what's in this module", "where does this function sit", "what does it contain" — reach for the map *first*, not a pile of `Read`s.

**`navigate`** — stateless cursor walk over the map:
1. **Orient**: call `navigate` with just `namespace` → the root view: cursor, child summaries, legal `moves`.
2. **Zoom**: pass `cursor` (current node id) + `move`: `{"ZoomIn": {"child": "<id>"}}` to descend, `"ZoomOut"` to ascend, `"Next"`/`"Prev"` for siblings, `{"Expand": {"levels": N}}` to see N levels at once.
3. **Peek**: `{"Peek": {"node": "<id>"}}` returns a node's full content without moving the cursor.
4. Every response carries `breadcrumb` (where you are, by layer) and `moves` (what is legal next) — never guess; only issue moves the response offers.

**`get_hierarchy`** — one shot, all layers around an item: `{namespace, node}` returns `ancestors` (every layer above), the `node`, and `descendants` (the whole subtree below), with `descendants_total` flagging truncation. Use it to answer "what is this item's full place in the system" without a manual climb.

### Session Start & Turn-1 Cold-Start Indexing

1. **Turn-1 Indexing**: If working on an unindexed repository or fresh clone, call `bootstrap_project` with `{ project_dir }` to index markdown guidance and top-level code symbols.
2. **Context Load**: On every new session, load context by calling `build_context` with:
   - `namespace`: canonical project namespace (optional; auto-resolves when omitted, see below)
   - `query`: "previous tasks, plans, pending work, key decisions, progress, recent context"
   - `token_budget`: 4096
3. **Engine Health**: Call `health` in parallel to verify Cloud engine connectivity.

### Namespace Derivation

All Memoreal operations require a namespace. The Memoreal MCP plugin automatically resolves the canonical project namespace from repository manifests (`package.json`, `Cargo.toml`, `pyproject.toml`, `go.mod`, `pom.xml`, etc., across 32 ecosystems), `.memoreal-namespace`, git remotes, and git worktrees — so agents can either omit `namespace` to let the MCP server resolve it automatically or pass the canonical project slug from `memoreal-ns`.
- **Worktree Stripping**: Always strip any worktree path components (`/.worktrees/*`, `/.claude/worktrees/*`, `/.opencode/worktrees/*`, `/.codex/worktrees/*`, `/.cursor/worktrees/*`).
- **No `org:` Prefix**: Never prepend an `org:` prefix to the namespace.
- **Worktree Consistency**: Git worktrees automatically resolve to the canonical repository project namespace, guaranteeing all worktrees share the exact same persistent memory namespace as the base repo.

### Memory Hygiene

- Search before encoding (`recall_memories`, `search_code`) to avoid duplicates.
- Give `feedback` on recalled memories (`useful: true | false`) to adjust retrieval salience.
- Run `consolidate` (and check `stats`) periodically to merge duplicates and promote high-salience memories.
<!-- memoreal:end -->
