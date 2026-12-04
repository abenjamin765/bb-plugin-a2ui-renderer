# A2UI Live Cards for bb

Lets agents in [bb](https://getbb.app) show interactive UI in chat — approval
cards, intake forms, live status boards, triage checklists — using the
[A2UI](https://a2ui.org/) protocol. When the user clicks a button, the agent
that drew the surface receives the click and the form values as a message.

## Install

```sh
bb plugin install git:github.com/abenjamin765/bb-plugin-a2ui-renderer
```

The plugin adds:

- **`a2ui_render`** and **`a2ui_check`** agent tools (render, or validate without rendering), plus the `a2ui-render` skill that teaches agents the protocol, including input checks and formatting functions.
- **`a2ui_diagram`** and **`a2ui_diagram_check`** turn a short list of nodes and connections into a styled, explorable map inline in chat. The map supports architecture, workflow, data flow, concept, and timeline explanations; click a node to focus its routes and read its detail.
- **Inline surfaces** in chat via the `::a2ui-inline{surface="<id>"}` directive (the tool result tells the agent to include it).
- **A2UI Surfaces** panel in the sidebar: every stored surface, click to preview.
- **Review button** — every agent message gets a **Review** action. It opens a card with the agent's question, each file the agent changed in that turn (text or image preview + Open in bb's file panel), and Approve / Request changes / reply. Your answer is sent as your next message.
- **Reply card (experimental, off by default)** — quick-reply buttons when an agent ends its turn waiting on you. Enable in the plugin settings.
- **`a2ui_ask`** — agents can build a review/question card from a title, markdown body, option buttons and a reply box, without writing A2UI.
- **Live team board** — `a2ui_team_board` (or `bb a2ui board`) shows a coordinator's child threads with status badges, links and Stop buttons, and keeps itself current as they start, finish, fail or wait on you.
- **`bb a2ui`** CLI to send, list, inspect and delete surfaces.

## How agents use it

An agent calls `a2ui_render` with an array of A2UI v1.0 messages:
`createSurface`, `updateComponents` (the component tree) and `updateDataModel`
(the data the components bind to with `{"@path": "/field"}`). Calling it again
with the same `surfaceId` updates the surface in place, which is how a
coordinator keeps one live status board instead of posting new messages.

Payloads are validated; errors go back to the agent as text so it can fix and
retry. See [skills/a2ui-render/SKILL.md](skills/a2ui-render/SKILL.md) for the
full agent guide and [skills/a2ui-render/examples/](skills/a2ui-render/examples/) for ready-made surfaces.

### Actions

When the user presses a Button, the agent's thread receives:

```
[a2ui_action]
{"type":"a2ui_action","surfaceId":"plan-approval","action":"plan_approve","context":{...},"dataModel":{...}}
```

`context` is the Button's `action.event.context` (paths resolve per row inside
a List); `dataModel` holds everything the user typed or toggled. With
`awaitAction: true`, the surface replaces the composer and the tool call
blocks until the user acts or dismisses it — useful for approval gates.

User edits persist across reloads.

## Components

Basic Catalog v1.0: `Text`, `Image`, `Icon`, `Video`, `AudioPlayer`, `Row`,
`Column`, `List`, `Card`, `Tabs`, `Modal`, `Divider`, `Button`, `TextField`,
`CheckBox`, `ChoicePicker`, `Slider`, `DateTimeInput`.

bb additions, accepted under the basic `catalogId`:

- `Badge` — status pill: `{"component":"Badge","text":"running","tone":"info"}`; tones `neutral | info | success | warning | danger`, both fields bindable.
- `Button` variant `danger` for destructive actions.
- `Diagram` — interactive node map with focused routes and details; use `a2ui_diagram` to build it without writing A2UI messages.

Other A2UI renderers don't know these two; avoid them in surfaces meant to run
outside bb. Everything renders with bb's own type, controls and colors, in
light and dark themes.

## CLI

```sh
bb a2ui send surface.json --name "My surface"   # or pipe JSON on stdin
bb a2ui list
bb a2ui get <surfaceId>
bb a2ui delete <surfaceId>
```

## Known limitation

Browsers can't unregister custom elements, so after the plugin is updated an
already-open bb window shows "Reload the window to show this surface" until
it is reloaded.

## Development

```sh
npm install
npx tsc --noEmit
bb plugin build
bb plugin install path:$(pwd)
bb plugin reload a2ui-renderer
```

## License

MIT
