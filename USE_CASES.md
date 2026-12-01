# A2UI in bb — ranked use cases

Where structured, interactive, agent-owned surfaces beat markdown and inline-vis
HTML in bb. Ranked by (frequency × pain of the markdown alternative × fit with
the two-way action round-trip). Example payloads for the top ones live in
[`skills/a2ui-render/examples/`](skills/a2ui-render/examples/).

---

## ⭐ Top 3 — build these first

### 1. Plan / decision approval card — `skills/a2ui-render/examples/plan-approval.json`
- **Who triggers:** a coordinator agent that has a plan ready, or any agent that hits a fork it shouldn't decide alone.
- **Surface shows:** the decision title and provenance, each option with a one-line rationale, a chip picker for the chosen option, an optional feedback field, and exactly one primary button ("Approve selected option") plus a quiet "Request changes".
- **User does:** picks an option, optionally types why, clicks once.
- **Agent receives:** `[a2ui_action]` with the action name, static context (`planId`), and the data model (`/form/option`, `/form/feedback`) — a machine-readable decision, not prose to parse.
- **Why markdown can't:** a markdown "reply A, B, or C" forces free-text parsing, can't carry structured rationale, can't default a recommendation, and can't block. With `awaitAction: true` the agent's turn *waits* on the surface, turning "please confirm" messages into a real gate.

### 2. Structured task intake form — `skills/a2ui-render/examples/task-intake.json`
- **Who triggers:** an agent (or a coordinator) at the start of a non-trivial task that needs scope, constraints, or preferences before work begins.
- **Surface shows:** goal (long text), areas-in-scope (multi-select chips), risk tolerance (single-select chips), thoroughness slider, a "draft PR when done" checkbox, one primary submit.
- **User does:** fills in 20 seconds of structured config instead of writing a paragraph of requirements.
- **Agent receives:** the full data model as typed JSON — arrays for multi-selects, numbers for sliders, booleans for checkboxes. No NLU on "also maybe tests, and don't go crazy".
- **Why markdown can't:** markdown has no inputs at all. inline-vis HTML could render a form, but the agent would own zero of the state, get no typed payload back, and couldn't re-render the same surface with prefilled corrections.

### 3. Multi-agent team status board — `skills/a2ui-render/examples/team-status.json`
- **Who triggers:** a coordinator running an engineer + critic team; renders once, then keeps re-rendering the **same surfaceId** as agents report.
- **Surface shows:** a live list (glyph · agent · current task · status), a summary line, and actions like "Reassign blocked work" / "Refresh".
- **User does:** glances at the board pinned in chat instead of reading a scrollback of status pings; clicks an action to intervene.
- **Agent receives:** intervention actions with context (which team, which blocked agent).
- **Why markdown can't:** a markdown status message is a new, immediately-stale message per update — chat becomes a wall of outdated snapshots. A2UI re-renders one surface in place via `@path` bindings, so the *same artifact* is always current. This is the canonical "live, agent-owned UI" case.

---

## The rest, ranked

### 4. PR / diff triage checklist — `skills/a2ui-render/examples/pr-triage.json`
- **Who:** a critic or review agent after producing a per-file review.
- **Shows:** PR summary line, one checkbox per changed file (bound per-row), a verdict chip picker, a summary field, "Submit review".
- **User:** checks files off as they eyeball them, picks a verdict, submits.
- **Agent gets:** `{files: [{path, reviewed}…], verdict, notes}` — knows exactly what was actually reviewed vs. rubber-stamped.
- **Why not markdown:** task-list `- [ ]` in chat is static text the user can't toggle; there's no way to return per-file state or a verdict as data.

### 5. Test-failure triage card — `skills/a2ui-render/examples/test-failures.json`
- **Who:** a test/engineer agent after a failing run.
- **Shows:** run stats, a compact list of failures (test name + one-line error), and the three real next moves: re-run failures, mark flaky, open logs.
- **User:** picks the disposition with one click.
- **Agent gets:** the chosen action with `run`/`count` context and continues the loop.
- **Why not markdown:** markdown can *show* failures fine, but the disposition ("flaky vs real vs fix now") comes back as prose, and re-pasting failures into a reply is friction. Buttons make the triage loop one click per cycle.

### 6. Release checklist — `skills/a2ui-render/examples/release-checklist.json`
- **Who:** a release agent shepherding a version cut.
- **Shows:** named checklist items as real checkboxes, a DateTimeInput for the deploy window, "Ship it" / "Hold release".
- **User:** checks items off as they complete out-of-band, sets the window, ships.
- **Agent gets:** the complete checklist state — it can refuse to ship with specifics ("flags + comms still unchecked") instead of asking "are we good?".
- **Why not markdown:** a markdown checklist can't be interacted with or read back; the agent never learns which boxes the user ticked.

### 7. Env / secret setup wizard
- **Who:** any agent blocked on missing configuration (API keys, target env, feature flags).
- **Shows:** obscured TextFields for secrets, an environment chip-picker, a "Test connection" button that re-renders the surface with a ✓/✗ line, then "Save & continue".
- **User:** pastes values into real password fields, verifies, submits.
- **Agent gets:** the config payload (or better: only a confirmation that secrets were stored via the secrets flow, never the values).
- **Why not markdown:** asking for secrets in chat trains users to paste credentials into transcripts. `obscured` TextFields + a verify-then-save loop are impossible in markdown.
- **Caveat:** real secret collection should hand off to bb's secrets plugin; A2UI is the wizard chrome around it.

### 8. Experiment / eval result comparison
- **Who:** an eval or research agent comparing runs (prompt variants, models, configs).
- **Shows:** Tabs — one per variant — each tab a compact card of metrics bound to the data model; a chip picker for "winner"; "Promote winner" button.
- **User:** flips between tabs, picks a winner, promotes.
- **Agent gets:** the pick plus the full metrics model it already wrote.
- **Why not markdown:** markdown tables compare two columns okay but degrade past that, can't switch views in place (Tabs), and the "promote" decision comes back as text. Note: keep each tab *summary-level* — deep tables still belong in files.

### 9. Quick poll across threads — `skills/a2ui-render/examples/quick-poll.json`
- **Who:** a coordinator collecting a preference from several agent threads and/or the human (e.g. "which storage layer?").
- **Shows:** the question, chip choices, a live tally line the coordinator re-renders as votes land.
- **User:** one tap to vote; watches the tally update.
- **Agent gets:** each vote as an action with the voter's thread context.
- **Why not markdown:** tallying markdown replies across threads is manual and the results are scattered; here the tally is a `@path` away and always current.

### 10. Destructive-action confirmation gate
- **Who:** any agent about to do something irreversible (drop a table, force-push, delete an environment).
- **Shows:** exactly what will happen and to what, a type-to-confirm TextField (or an explicit checkbox), one danger-styled primary confirm.
- **User:** reads, confirms deliberately.
- **Agent gets:** a single unambiguous `confirm` action with the exact target in context — with `awaitAction: true`, the turn blocks until it arrives.
- **Why not markdown:** "reply YES to continue" is ambiguous (quotes, casing, sarcasm) and produces no structured record of what was confirmed.

---

## Anti-use-cases — when A2UI is the wrong tool

- **Explanations, plans-as-prose, code snippets, command output** → markdown. It's cheaper and reads better.
- **One-off charts, diagrams, pixel-exact mockups** → inline-vis HTML. A2UI's catalog is deliberately small; don't fight it.
- **Anything the user only reads, once** → markdown. A2UI earns its cost when there's interaction, live updates, or typed data coming back.
- **Long documents** → files. Surfaces should be glanceable cards, not pages.
