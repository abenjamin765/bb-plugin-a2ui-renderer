## What you get

Agents can stop asking you to type answers in prose. Instead they draw a small interactive card in the chat: pick option A, B or C and add a note; fill a task brief with chips, sliders and checkboxes; tick off a PR review checklist; or watch a team status board that the coordinator updates in place as its agents report in.

Agents can also show a styled, explorable diagram for systems, workflows, data flows, timelines, and related ideas. Click a node to focus its routes and read its detail.

When you press a button, the agent that drew the card gets a message with the action you chose and every value you entered, as structured data it can act on directly. An agent can also wait on a card: the card takes the place of the message box, and the agent resumes only when you answer or dismiss it, which makes approval gates real.

## How it works

Agents use the `a2ui_render` tool and an included skill that teaches them the open A2UI protocol. A card is a tree of standard components — text, buttons, text fields, checkboxes, choice chips, sliders, lists, tabs — plus a status badge and a destructive button style added for bb. Sending the same card ID again updates the card instead of posting a new one.

Cards are drawn with bb's own type, controls and colors, in light and dark themes. Malformed cards are rejected with an error the agent can fix, and what you type into a card survives a reload.

## Review in one click

Every agent message gets a **Review** button. It opens a card with the agent's question, a preview of each file it changed in that turn with a button to open it in bb, and Approve, Request changes or a typed reply. Your answer goes back as your next message.

## Live team board

When an agent coordinates other agents, one call puts a board in the chat that lists every child thread with a status badge — running, needs you, failed or idle — a link to open it, and a Stop button for the ones still running. The board updates itself as the children start, finish, fail or wait for your answer.

## Also included

- An **A2UI Surfaces** panel in the sidebar that lists every card agents have drawn, with a live preview of each.
- A `bb a2ui` command to send, list, inspect and delete cards from a script or terminal.
- Seven example cards in the source repository: plan approval, task intake, team status, PR triage, test-failure triage, release checklist and quick poll.

## Requirements

None beyond bb. Cards render locally; no external service or account is involved.

## Learn more

- [A2UI protocol](https://a2ui.org/)
- [Source and examples](https://github.com/abenjamin765/bb-plugin-a2ui-renderer)
