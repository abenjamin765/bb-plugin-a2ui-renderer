# A2UI Renderer — BB Plugin

Render **A2UI (Agent-to-User Interface)** surfaces natively inside BB.

## What it does

A2UI lets AI agents compose **declarative UI** as structured JSON messages
instead of HTML or plain text. This plugin:

1. **Stores A2UI surfaces** sent by agents, the CLI, or API calls
2. **Renders them as native React components** using `@a2ui/react` in BB's UI
3. **Provides an agent tool** (`a2ui_render`) for agents to create surfaces
4. **Exposes a CLI** (`bb a2ui send`) for quick testing

## Components supported

The Basic Catalog v1.0 components render natively:
- **Layout**: Card, Column, Row
- **Content**: Text (with Markdown), Image, Icon, Divider
- **Interactive**: Button, TextField, Switch, Slider, Chip, CheckBox, RadioButtonGroup
- **Data**: List (with templates), ProgressBar, Spinner, Badge

## Agent tool

```
a2ui_render(
  name: "Dashboard",        // optional
  messages: [...]            // A2UI messages array
)
```

## CLI

```bash
bb a2ui list                    # List all surfaces
bb a2ui get <id>                # Get surface details
bb a2ui delete <id>             # Delete a surface
bb a2ui send messages.json      # Send a surface from JSON
```

## Architecture

- **Backend** (`server.ts`): SQLite storage, RPC, agent tool, CLI
- **Frontend** (`app.tsx`): A2UI Renderer nav panel + inline message directive
- **Dependencies**: `@a2ui/react`, `@a2ui/web_core`, `@a2ui/markdown-it`

## Links

- [A2UI docs](https://a2ui.org/)
- [A2UI GitHub](https://github.com/a2ui-project/a2ui)
- [A2UI spec v1.0](https://a2ui.org/specification/v1.0-a2ui/)
