# A2UI Renderer — BB Plugin

Render **A2UI (Agent-to-User Interface)** surfaces natively inside BB.

A2UI lets AI agents compose declarative UI as structured JSON messages
that render as real React components with live data binding — forms, lists,
cards, buttons, dashboards — not static HTML or text.

## What's included

| Layer | File | Purpose |
|-------|------|---------|
| Backend | `server.ts` | SQLite storage, RPC, agent tool (`a2ui_render`), CLI (`bb a2ui`) |
| Frontend | `app.tsx` | Nav panel for listing/viewing surfaces, renders with `@a2ui/react` |
| Skill | `skills/a2ui-render/SKILL.md` | Tells agents how to compose and render A2UI surfaces |

## Quick start

### From the CLI

```bash
# Create a test surface
cat > surface.json << 'EOF'
[
  {
    "version": "1.0",
    "createSurface": {
      "surfaceId": "test",
      "catalogId": "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json"
    }
  },
  {
    "version": "1.0",
    "updateComponents": {
      "surfaceId": "test",
      "components": [
        { "id": "root", "component": "Card", "child": "col" },
        { "id": "col", "component": "Column", "children": ["title", "body"] },
        { "id": "title", "component": "Text", "text": {"@path": "/title"} },
        { "id": "body", "component": "Text", "text": {"@path": "/body"} }
      ]
    }
  },
  {
    "version": "1.0",
    "updateDataModel": {
      "surfaceId": "test",
      "path": "/",
      "value": { "title": "Hello A2UI", "body": "Rendered inside BB" }
    }
  }
]
EOF

bb a2ui send surface.json --name "My First Surface"
```

### From an agent

Agents call the `a2ui_render` tool with an A2UI messages array:

```json
{
  "name": "Weather Dashboard",
  "messages": [
    {
      "version": "1.0",
      "createSurface": {
        "surfaceId": "weather",
        "catalogId": "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json"
      }
    },
    {
      "version": "1.0",
      "updateComponents": {
        "surfaceId": "weather",
        "components": [
          { "id": "root", "component": "Card", "child": "content" },
          { "id": "content", "component": "Column", "children": ["city", "temp"] },
          { "id": "city", "component": "Text", "text": {"@path": "/city"} },
          { "id": "temp", "component": "Text", "text": {"@path": "/temperature"} }
        ]
      }
    },
    {
      "version": "1.0",
      "updateDataModel": {
        "surfaceId": "weather",
        "path": "/",
        "value": { "city": "London", "temperature": "18°C" }
      }
    }
  ]
}
```

The surface appears in the **A2UI Surfaces** panel in BB's sidebar.

## Managing surfaces

```bash
bb a2ui list              # List all surfaces
bb a2ui get hello-world   # Get a surface by ID
bb a2ui delete hello-world  # Delete a surface
```

## How A2UI works

A2UI separates **presentation** (component tree) from **data** (data model):

1. **createSurface** — declares a rendering surface with a catalog
2. **updateComponents** — defines the UI tree (buttons, text, forms, etc.)
3. **updateDataModel** — supplies the data that components bind to via `@path`

Components use `{"@path": "/fieldName"}` to bind to data model fields, so the
UI updates when data changes without rebuilding the component tree.

## Components (Basic Catalog v1.0)

### Layout
- **Column** — vertical stack
- **Row** — horizontal stack
- **Card** — bordered container

### Content
- **Text** — plain text or Markdown
- **Image** — with variants (icon, avatar, header, etc.)
- **Icon** — 50+ built-in icons
- **Divider** — horizontal rule

### Interactive
- **Button** — primary, secondary, text variants with action events
- **TextField** — text, number, email, password, multiline
- **Switch** — boolean toggle
- **Slider** — numeric range
- **Chip** — selectable tag
- **CheckBox** — boolean checkbox
- **RadioButtonGroup** — single selection from options

### Data display
- **List** — with template-based rendering
- **ProgressBar** — progress indicator
- **Spinner** — loading indicator
- **Badge** — status label

## Protocol versions

This plugin targets A2UI protocol **v1.0** with the Basic Catalog. The
`@a2ui/react` package also supports v0.8, v0.9, and v0.9.1 messages.

## Dependencies

| Package | Purpose |
|---------|---------|
| `@a2ui/react` | React renderer for A2UI surfaces |
| `@a2ui/web_core` | MessageProcessor, Basic Catalog, data binding |
| `@a2ui/markdown-it` | Markdown rendering in Text components |

## Links

- [A2UI documentation](https://a2ui.org/)
- [A2UI GitHub](https://github.com/a2ui-project/a2ui)
- [A2UI spec v1.0](https://a2ui.org/specification/v1.0-a2ui/)
- [A2UI Playground](https://go.copilotkit.ai/a2ui-playground)
