---
name: a2ui-render
description: "Show visual explanations and interactive cards in bb chat. Prefer a2ui_diagram over a long text explanation for systems, workflows, data flows, timelines, plans, and relationships. Use a2ui_ask for reviews and decisions, a2ui_render for forms and live cards, and a2ui_team_board for child threads."
---

# A2UI Renderer

Render native, interactive UI surfaces inside BB chat with the **a2ui_render**
tool: declarative JSON messages → real React components with live data binding
and two-way actions. Complete, validated payloads live in `examples/` next to
this file (paths below are relative to this skill's directory).

## Choose a visual explanation first

| Need | Use |
|------|-----|
| Systems, workflows, data flows, timelines, plans, related ideas | **a2ui_diagram** — prefer this when the connections matter |
| A simple fact, code sample, or short answer | **Markdown** |
| Charts or pixel-exact mockups | **inline-vis HTML** |
| User input (forms, pickers, checkboxes) | **a2ui_render** |
| A decision/approval that must come back as typed data | **a2ui_render** (+ `awaitAction: true` to block) |
| A board you update live as work progresses | **a2ui_render** (re-render same `surfaceId`) |

Keep the reply around a diagram to one or two takeaway sentences. Put short
explanations in each node's `detail` so the reader can explore them on click.
Use prose for nuance that the map cannot express accurately.

## Diagram shortcut

Call `a2ui_diagram` with a unique `surfaceId`, a title, optional one-sentence
`summary`, `kind` (`architecture`, `workflow`, `dataflow`, `concept`, or
`timeline`), 2–24 `nodes`, and up to 40 `edges`. A node has `id`, `label`, and
optional `detail`, `group`, and `tone` (`neutral`, `accent`, `success`,
`warning`, `danger`). Each edge has `from`, `to`, and optional `label`.

```json
{"surfaceId":"request-flow","title":"How a request reaches the agent","kind":"workflow","nodes":[{"id":"user","label":"User asks","tone":"accent"},{"id":"agent","label":"Agent plans","detail":"The agent chooses tools and checks their results."},{"id":"result","label":"Answer appears","tone":"success"}],"edges":[{"from":"user","to":"agent"},{"from":"agent","to":"result","label":"verified result"}]}
```

The tool returns a `::a2ui-inline{surface="id"}` directive. Include it on its
own line in the reply. Reuse the same `surfaceId` to replace the diagram in
place. Use `a2ui_diagram_check` to validate a large map without rendering it.
Give nodes concise labels, label routes only when it adds meaning, and keep
the graph small enough to read in one frame. The viewer can scroll and focus
nodes to inspect details and connected routes.

## Message format (v1.0)

Every surface needs all three message types, each with `"version": "1.0"`:

```json
[
  { "version": "1.0",
    "createSurface": {
      "surfaceId": "auth-plan-review",
      "catalogId": "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json" } },
  { "version": "1.0",
    "updateComponents": {
      "surfaceId": "auth-plan-review",
      "components": [
        { "id": "root", "component": "Card", "child": "col" },
        { "id": "col", "component": "Column", "children": ["title", "okBtn"] },
        { "id": "title", "component": "Text", "text": { "@path": "/title" } },
        { "id": "okTxt", "component": "Text", "text": "Done" },
        { "id": "okBtn", "component": "Button", "child": "okTxt", "variant": "primary",
          "action": { "event": { "name": "done", "context": { "ref": "42" } } } }
      ] } },
  { "version": "1.0",
    "updateDataModel": {
      "surfaceId": "auth-plan-review", "path": "/", "value": { "title": "Hello" } } }
]
```

- The root component **must have id `"root"`**; make it a `Card`.
- `child` takes one id; `children` takes an array of ids. IDs unique per surface.
- Bind data with `{"@path": "/field"}`; literals work too. Interpolate with
  `{"@call": "formatString", "args": {"value": "Hi ${/name}"}}`.
- **List templates:** `children: { "componentId": "row", "path": "/items" }` —
  inside the template, bind item fields with *relative* paths: `{"@path": "name"}`.

## Components (Basic Catalog v1.0 — the real list)

- **Layout:** `Column`, `Row` (`children`, `justify`, `align`, `weight`), `Card` (`child`), `List` (`children` ids or template, `direction`), `Tabs` (`tabs: [{title, child}]`), `Modal` (`trigger`, `content` ids), `Divider`
- **Content:** `Text` (`text`, `variant: "caption"|"body"`, markdown ok), `Image`, `Video`, `AudioPlayer`
- **Status (bb addition):** `Badge` (`text`, `tone: "neutral"|"info"|"success"|"warning"|"danger"`; both may be `@path`, so a data-model update re-tones it)
- **Input:** `Button` (`child`, `variant: "default"|"primary"|"borderless"|"danger"`, `action`; `danger` is a bb addition for destructive actions),
  `TextField` (`label`, `value`, `variant: "shortText"|"longText"|"number"|"obscured"`),
  `CheckBox` (`label`, `value` bool),
  `ChoicePicker` (`options: [{label, value}]`, `value` string-array, `variant: "mutuallyExclusive"|"multipleSelection"`, `displayStyle: "chips"|"checkbox"`),
  `Slider` (`min`, `max` required, `value` number),
  `DateTimeInput` (`value`, `enableDate`, `enableTime`)

`Badge` and the `danger` variant are bb extensions accepted under the basic
catalogId; other A2UI renderers won't know them, so don't use them in surfaces
meant to run outside bb.

⚠️ **Do not use** `Switch`, `Chip`, `RadioButtonGroup`, `ProgressBar`, or
`Spinner` — they are **not** in this catalog and fail validation. Use
`CheckBox`, `ChoicePicker`, and `Badge` instead. `Icon` works (common names
map to bb's icons).

## Design guide

1. **Card at the root, one Column inside.** Title as `### markdown` in a Text,
   a `caption` Text under it for provenance ("coordinator · run #1847").
2. **One primary action per surface.** The primary Button is the thing you
   want clicked; everything else is `default` or `borderless`. Buttons go in a
   right-aligned Row at the bottom (`"justify": "end"`).
3. **Compact over complete.** A surface is a glanceable card, not a page —
   ~10–15 components max. Long content belongs in a file the surface links to.
4. **Bind, don't bake.** Anything that can change goes in the data model via
   `@path`. To update live, call `a2ui_render` again with the **same
   `surfaceId`** and a new `updateDataModel` — the surface re-renders in place.
   Sending only an `updateDataModel` keeps what the user has typed elsewhere.
   Surface ids are global across threads and owned by the thread that first
   used them, so make them specific (`checkout-team-board`, not `status`).
5. **Descriptive action names.** `plan_approve`, `test_mark_flaky` — never
   `click`/`submit`. Put stable identifiers (`planId`, `pr`, `run`) in
   `action.event.context`, not user-typed values (those ride in the data model).
6. **Pre-fill sensible defaults** in the data model so one click is enough.

## Recipes — copy from examples/

Validated, renderable payloads; adapt the data model, keep the skeleton.

1. **Decision/approval card** — `examples/plan-approval.json`: options with
   rationale, chip picker, feedback field, approve/request-changes.
2. **Task intake form** — `examples/task-intake.json`: longText goal,
   multi-select chips, slider, checkbox, submit. Use `awaitAction: true` to
   block the turn until the user submits or dismisses.
3. **Live status board** — `examples/team-status.json`: List + template with
   relative `@path` bindings; re-render the same `surfaceId` to update.
4. **Checklist with per-row state** — `examples/pr-triage.json` or
   `examples/release-checklist.json`: CheckBoxes bound per item, verdict
   picker, primary submit.
5. **Action triage card** — `examples/test-failures.json`: read-only list +
   disposition buttons with `run`/`count` context.

## Using the tool

```
a2ui_render(name: "Friendly name", messages: [...], awaitAction: false)
```

Returns a `::a2ui-inline{surface="id"}` directive — **include it on its own
line in your reply** so the surface renders inline. Validation errors come
back as text: fix the payload and retry. To re-show a stored surface later,
emit the directive again yourself.

CLI equivalent for hand-testing: `bb a2ui send examples/plan-approval.json --name "Plan approval"`.

- `a2ui_check(messages)` validates exactly like `a2ui_render` but stores and
  shows nothing — use it while drafting a large surface.
- To remove a surface, call `a2ui_render` with only
  `[{"version":"1.0","deleteSurface":{"surfaceId":"<id>"}}]`.

## Asking the user (shortcut)

For a review, approval or question, call `a2ui_ask(title, body?, options?, allowReply?)` instead of
writing A2UI: `options` become buttons (first is primary), `allowReply` adds a text box, and `files` (absolute paths)
shows text or image previews with Open buttons — pass the files you want reviewed.
The answer arrives as `[a2ui_action]` with `context.choice` or `context.reply`.

## Team board (coordinators)

If you spawn child threads, call `a2ui_team_board(title?)` once (or run
`bb a2ui board "<title>"` from your thread) and include the directive it
returns. The board lists your children with a status badge (running / needs
you / failed / idle), links to each thread, and a Stop button for running ones.
It updates itself as children start, finish, fail or wait for the user — don't
re-render it or post status updates by hand.

## Validation and formatting functions

Bind a computed value with `{"call": "<fn>", "args": {...}}`:
`formatString`, `formatNumber`, `formatCurrency` (`value`, `currency`),
`formatDate`, `pluralize`, and logic `and` / `or` / `not`.

Input checks: add `"checks": [{"condition": {"call": "email", "args": {"value": {"@path": "/email"}}}, "message": "Enter a valid email"}]`
to a TextField (shows the message) **and to the submit Button** (disables it
while any condition fails). Check functions: `required`, `regex`, `length`,
`numeric`, `email`. A Button action can also be
`{"functionCall": {"call": "openUrl", "args": {"url": "https://…"}}}` to open a
link without messaging the agent.

## Actions

A Button's `action.event` is delivered to **the thread that called
`a2ui_render`** (stored with the surface). `context` values may be literals or
bindings; bindings are resolved when the user clicks, so they carry what the
user typed. Every action also carries the surface's whole data model.

```json
{ "id": "approve", "component": "Button", "child": "approveText", "variant": "primary",
  "action": { "event": { "name": "approve_plan",
    "context": { "choice": {"@path": "/form/choice"}, "planId": "auth-v3" } } } }
```

**Inside a List template**, relative paths resolve against the clicked row:
`"context": {"itemId": {"@path": "id"}}` gives that row's `id`. Clicks on
different rows are told apart by `context` (all rows share the template's
`sourceComponentId`).

### Inline mode (default): action arrives as a new message

The user sees a short line (`A2UI action \`approve_plan\` on “Plan approval”`).
You also get an agent-only part. If you are mid-turn it steers in; otherwise it
starts a new turn:

```
[a2ui_action] The user triggered an action on A2UI surface "plan-approval". To update the surface, call a2ui_render again with the same surfaceId.
{"type":"a2ui_action","surfaceId":"plan-approval","surfaceName":"Plan approval","action":"approve_plan","sourceComponentId":"approve","context":{"choice":["a"],"planId":"auth-v3"},"dataModel":{"form":{"choice":["a"],"feedback":"ship it"}}}
```

| field | meaning |
|---|---|
| `action` | `action.event.name` |
| `sourceComponentId` | id of the Button (the template id for List rows) |
| `context` | `action.event.context` with bindings resolved |
| `dataModel` | the surface's full data model at click time (form fields, toggles) |

The JSON is capped at about 6 KB and marked `…(truncated)` past that. While a
send is in flight the surface's buttons are disabled, then the clicked button
shows ✓ (or ⚠ on failure). The surface stays as it is until you change it.
Respond by calling `a2ui_render` again with the **same surfaceId**. A
re-render replaces the user's unsaved edits with your new data model.

User edits (typing, toggles, sliders) are saved per surface and survive chat
reloads, until the next re-render.

### awaitAction: block until the user answers

```
a2ui_render(name: "Approve plan", messages: [...], awaitAction: true)
```

The surface replaces the composer, showing a **Dismiss** link. bb may first
return "The request is shown to the user. A successful result will arrive
separately…". If so, end your turn or do other work, without asking again. The
final tool result is either

```
[a2ui_action]
{"type":"a2ui_action","surfaceId":"await-test","surfaceName":"Await test","action":"approve","sourceComponentId":"yes","context":{"plan":"v2"},"dataModel":{}}
```

or, if the user dismisses it,
`The user dismissed A2UI surface "<id>" without acting (<reason>).`
The first action ends the wait, and later clicks do nothing. Use awaitAction
for one decision: approve or reject, pick an option. Use inline mode for
surfaces that stay up and take several actions.
