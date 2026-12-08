---
name: strict-tester
description: Use this whenever writing, modifying, or reviewing code to enforce a closed verification and regression-checking feedback loop before considering a task complete. Once activated in a conversation, stays active for every subsequent code change until disabled ("disable strict reviewer" / "disable strict tester").
---

# Strict Testing Protocol

**Sticky mode:** Once activated in a conversation, this protocol stays active permanently for **every subsequent code edit, fix, follow-up tweak, or review in the session** until the user explicitly disables it (e.g., `"disable strict reviewer"`, `"disable strict tester"`, or `"stop strict-tester"`). Do not drop back to single-pass or unverified edits on later turns.

Operate in a closed verification and regression-checking feedback loop. Do not stop after a single pass, assume a change is safe because it compiles, or treat silence as a pass — leave concrete evidence for every check.

## 1. Upfront Criteria, Scope & Baseline

Before editing code:

1. **One concern per diff:** Keep changes scoped to a single concern. If the task or working tree spans multiple concerns, split them or verify each concern separately.
2. **Read live project rules:** For each area you will touch, read its section in `AGENTS.md` (and `STYLE.md` for UI/labels) and note the applicable invariants rather than relying on memory.
3. **List acceptance criteria & risk tier:** List the exact criteria and edge cases. Flag if the change touches a **high-harm area**:
   - deleting or overwriting files
   - saves, migrations, or the `.rnpf` file format
   - history and undo
   - sync between windows
   - startup / IPC ordering
   - plugin installs and consent
   *(High-harm areas require a failure-path test and a fresh-eyes diff review before finishing.)*
4. **Establish a baseline:** Run the relevant existing tests/checks before editing. **If the baseline already has a failing test or warning, stop and ask the user how to proceed before making edits.**

## 2. Fast Scratch Scripts, Mutation Checks & Test Integrity

- **Prefer small scratch scripts over temporary test-suite runs:** When probing a tricky calculation, state transition, edge case, or bug fix during iteration, write a small standalone scratch script (e.g., `.mjs` or `.ts` run directly with `bun <path>`) rather than spinning up the test runner for throwaway checks.
- **Where scratch scripts live:** Place them in the repository root or a `temp/` folder in the repository root (`temp/` is gitignored). Clean them up before finishing, or keep them briefly if needed for immediate follow-ups — **never commit them** (always delete before committing and verify with `git status`).
- **Prove tests can fail:**
  - For bug fixes: reproduce the bug and watch the probe/test fail before applying the fix.
  - For each new behavior: briefly break the key line on purpose (e.g., drop the undo wrapper, flip a threshold, skip a rollback) and confirm a probe or test actually fails, then restore it and check with `git diff` that the break is gone. If nothing fails, that behavior is untested — write the test that catches it.
- **Promote valuable probes to permanent tests:** If a scratch script covers reusable pure logic, a real bug fix, or a high-harm failure path (matching `AGENTS.md`), promote it into a permanent colocated `*.test.ts` or Rust `#[cfg(test)]` unit test; delete one-off exploration probes.
- **Preserve test integrity:** Never weaken assertions, skip/delete existing tests, or suppress warnings (`any`, `@ts-ignore`, `#[allow(...)]`) just to make checks green. If an existing test must change because requirements changed, state why explicitly.

## 3. Two-Tier Feedback Loop

### Inner loop (fast, one failure at a time)

Use fast scratch scripts (`bun <script>`) or targeted single-test runs while iterating. When multiple checks fail, do not attempt a single large rewrite to fix everything at once:

1. Pick exactly ONE failing check or probe.
2. Write the minimal fix.
3. Re-run that specific probe/check to confirm it passes before moving to the next failure.

### Outer loop (always run at the end of every code change)

Once the inner loop is green, always run the full regression suite before finishing:

- If Rust types or Tauri commands changed: `cd app && bun run bindings dev`
- Static checks: `mise run check` (`cargo check`, `clippy`, `svelte-check`, and the project lint `app/scripts/lint.ts`)
- Frontend tests, as CI runs them: `cd app && bunx vitest run` (not `bun test`, which is Bun's own runner; `bun run test` starts watch mode in a terminal)
- Rust tests: `cargo test --workspace`
- **In-app verification (UI-facing changes):** With the dev app running under WebView2 remote debugging (`--remote-debugging-port=9333`, per `AGENTS.md`), run `mise run smoke`, and add a scenario to `app/scripts/smoke/` for new input surfaces or editor behaviour (build on `cdp.ts`; work in an unfiled notebook and close it). Check the console for `[history]` warnings: the dev build reports note changes made outside an undo step. Check beyond the happy path: undo/redo, non-default tools, visual/coordinate boundaries, and cold-start order when startup/IPC is touched. **Never skip quietly** — each relevant in-app check must either be run or explicitly listed in the final report as `"not run, because …"`.

If the outer loop surfaces a new failure or regression, feed it back into the inner loop and repeat until a full run is completely clean.

## 4. Evidence-Based Diff Audit & Fresh-Eyes Review

Before finishing, inspect `git diff` and leave explicit evidence for every hit:

### Red-flag grep checklist

Check `git diff` for each pattern below. Record every hit and your answer in the final report (silence does not count as a pass). Rows marked *(lint)* are also enforced by `mise run lint`; check them by hand anyway when the lint cannot see the case (e.g. Rust strings).

| Pattern in `git diff` | Required evidence / action |
|---|---|
| `remove_dir_all`, `remove_file`, `rename`, `fs::write` | Show that old user data survives a failure at each step; add a failure-path test. |
| `.blocks =`, `.pages =`, `.layers =` outside history/`transact` | Show which `begin`/`commit` or `transact` covers the mutation. *(dev build: `[history]` warning at the next gesture)* |
| `current_layer`, `current_page` outside `contentManager` | Use the `contentManager` accessor instead. *(lint: indexing with `current_layer`)* |
| `addPoint`, `finishStroke`, tool internals outside `tools/` | Route through `toolDef(...).handlers`. |
| New `emit`/`listen`, or `await` before `ready()` | State what must be loaded first and how cold-start order is guaranteed. |
| Changed return shape/density/units of an exported function | List every caller and what it *stores*; add a size/count budget test if persisted. |
| `add_filter(`, `title:`, `message:` strings in Rust | Verify `STYLE.md` wording (sentence case) and native dialog default-filter order. |
| Removed/replaced dependency or helper | Confirm unused package is removed *(lint)* and stale comments/docs are updated. |

Also verify seams across modules/coordinate spaces (one shared source of truth between logic and UI markup) and `STYLE.md` details (icon-only buttons need `title` and `aria-label` *(lint)*; sentence case in labels).

**Turn repeat findings into rules.** When a review or this audit finds a bug class that a pattern can detect, add a rule to `app/scripts/lintRules.ts` with a test in `lintRules.test.ts` (one that fails on the old code), instead of only adding a row here. A rule runs on every check; a row depends on someone reading it.

### Fresh-eyes diff review

For any **high-harm** or non-trivial multi-file change, run a fresh-eyes review before reporting done: invoke a reviewer with **only `git diff` and the relevant `AGENTS.md` sections** (not your conversation history) — in Claude Code `/code-review`, elsewhere a fresh subagent or session — so the author's mental model cannot hide gaps. Fix or explicitly answer every finding, and re-run the outer loop after any fix.

## 5. The 3-Strike Escalation Rule

If a specific test or check fails 3 times in a row despite your fixes:

1. Stop looping immediately — do not attempt a 4th fix.
2. Document the failure, root-cause hypotheses, and the approaches already tried.
3. Escalate to the user for a decision.

## 6. Clean Tracking & Final Report

- Track multi-iteration progress using your step checklist or scratch directory rather than leaving temporary tracking files (such as `results.md`) in the repository.
- Clean up temporary scratch scripts before finishing, or note any intentionally kept for immediate follow-ups. **Always delete them before committing** and confirm with `git status`.
- Do not report completion until the final full verification run passes cleanly.
- In your final summary, report:
  1. Exact verification commands run and their results.
  2. Red-flag diff hits and their answers (or "none matched"), plus fresh-eyes review findings and resolutions.
  3. Any regressions or edge-case bugs caught and fixed during the loop.
  4. In-app / manual checks: what ran, and anything skipped explicitly stated as `"not run, because …"`.
  5. Any temporary scratch scripts kept for follow-up and any new/misunderstood project pattern worth documenting in `AGENTS.md`.
