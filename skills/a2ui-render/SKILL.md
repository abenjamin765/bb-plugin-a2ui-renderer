---
name: a2ui-render
description: Render interactive A2UI (Agent-to-User Interface) surfaces inside BB using the a2ui_render tool. Use when asked to show a form, dashboard, list, card, or any interactive UI element — not just text or code blocks.
---

# A2UI Renderer

Render native, interactive UI surfaces inside BB using the **a2ui_render** tool.
A2UI surfaces use declarative JSON messages that BB renders as real React
components with live data binding, not static HTML or text.

## When to use

- Show a form, dashboard, card, list, or interactive widget
- Present structured data that benefits from visual layout (not tables)
- Give the user buttons, sliders, or other interactive controls
- Display multi-step flows or wizards

## Components (Basic Catalog v1.0)

### Layout
- **Column** — vertical stack. `children: ["id1", "id2"]`
- **Row** — horizontal stack. `children: ["id1", "id2"]`
- **Card** — bordered container. `child: "childId"`

### Content
- **Text** — plain text or simple Markdown. `text: "hello"` or `text: {"@path": "/title"}`
- **Image** — `url: "https://..."`, `description: "alt text"`, `variant: "icon"|"avatar"|"smallFeature"|"mediumFeature"|"largeFeature"|"header"`
- **Icon** — `name: "home"|"search"|"settings"|"check"|"close"|...` (see full list below)
- **Divider** — horizontal rule, no props

### Interactive
- **Button** — `child: "textId"`, `variant: "primary"|"secondary"|"text"`, `action: { event: { name: "my_action", context: { key: "value" } } }`
- **TextField** — `label: "Name"`, `value: {"@path": "/form/name"}`, `placeholder: "..."`, `variant: "text"|"number"|"email"|"password"|"multiline"`, `readOnly: true`
- **Switch** — `label: "Enable"`, `value: {"@path": "/enabled"}`
- **Slider** — `label: "Volume"`, `value: {"@path": "/volume"}`, `min: 0`, `max: 100`, `step: 1`
- **Chip** — `label: "Tag"`, `selected: {"@path": "/selected"}`
- **CheckBox** — `label: "Accept"`, `value: {"@path": "/accepted"}`
- **RadioButtonGroup** — `label: "Choose"`, `options: [{"value":"a","label":"A"},{"value":"b","label":"B"}]`, `value: {"@path": "/choice"}`

### Data display
- **List** — `children: {"path": "/items", "componentId": "itemTemplate"}`, `direction: "vertical"|"horizontal"`
- **ProgressBar** — `value: {"@path": "/progress"}`, `max: 100`
- **Spinner** — loading indicator, no props
- **Badge** — `label: "New"`, `variant: "default"|"secondary"|"destructive"`

### Full icon names
`accountCircle, add, arrowBack, arrowForward, attachFile, calendarToday, call, camera, check, close, delete, download, edit, event, error, fastForward, favorite, favoriteOff, folder, help, home, info, locationOn, lock, lockOpen, mail, menu, moreVert, moreHoriz, notificationsOff, notifications, pause, payment, person, phone, photo, play, print, refresh, rewind, search, send, settings, share, shoppingCart, skipNext, skipPrevious, star, starHalf, starOff, stop, upload, visibility, visibilityOff, volumeDown, volumeMute, volumeOff, volumeUp, warning`

## Message format (v1.0)

Every surface needs three message types:

```json
[
  {
    "version": "1.0",
    "createSurface": {
      "surfaceId": "my-surface",
      "catalogId": "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json"
    }
  },
  {
    "version": "1.0",
    "updateComponents": {
      "surfaceId": "my-surface",
      "components": [
        { "id": "root", "component": "Card", "child": "content" },
        { "id": "content", "component": "Column", "children": ["title", "body", "btn"] },
        { "id": "title", "component": "Text", "text": {"@path": "/title"} },
        { "id": "body", "component": "Text", "text": {"@path": "/body"} },
        { "id": "btnText", "component": "Text", "text": "Click me" },
        {
          "id": "btn",
          "component": "Button",
          "child": "btnText",
          "variant": "primary",
          "action": { "event": { "name": "clicked", "context": {} } }
        }
      ]
    }
  },
  {
    "version": "1.0",
    "updateDataModel": {
      "surfaceId": "my-surface",
      "path": "/",
      "value": {
        "title": "Hello A2UI",
        "body": "This renders as native BB components."
      }
    }
  }
]
```

### Data binding

- `{"@path": "/fieldName"}` — binds to a field in the data model
- `{"@call": "formatString", "args": {"value": "Hello ${/name}"}}` — string interpolation
- Literal values work too: `"text": "Hello world"`

### Actions

Buttons dispatch events. The `action.event.name` is the event name, and
`action.event.context` carries data. When the user clicks, the event fires
but the surface stays as-is; the agent can send new `updateDataModel` or
`updateComponents` messages to respond.

## Using the tool

Call **a2ui_render** with:

```
name: "My Dashboard"  (optional friendly name)
messages: [<a2ui messages array>]
```

The tool returns a confirmation and a directive that renders the surface
inline in the chat. To re-render a stored surface later, include the
directive `::a2ui-inline{surface="surface-id"}` in your response text.

## Tips

1. **Always** include all three message types: createSurface, updateComponents, updateDataModel
2. Use `@path` bindings for dynamic data, not hardcoded strings in Text
3. Keep component IDs unique within a surface
4. The `child` property holds a single component ID; `children` holds an array
5. Use Card as the outermost container for polished appearance
6. Test your JSON is valid before calling the tool
7. Use Markdown in Text for simple formatting: `**bold**`, `*italic*`, `### headings`
8. For lists with templates, use the List component with a template component ID

## Re-rendering a surface

To show a previously stored surface again, include this directive in your
response (on its own line):

```
::a2ui-inline{surface="surface-id"}
```

This renders the stored surface live, with any updates the agent has sent since.
