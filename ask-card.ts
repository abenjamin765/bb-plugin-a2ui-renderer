// Builds the A2UI messages for a review/question card from a few plain fields.
// Pure: no bb APIs, so it can be unit-tested (see test.ts).

export const ASK_CHOICE = "ask_choice";
export const ASK_REPLY = "ask_reply";
/** Handled in the app (opens bb's file preview); never sent to the agent. */
export const OPEN_FILE = "open_file";

import type { FilePreview } from "./file-preview";
export type { FilePreview } from "./file-preview";

export type AskInput = {
  title: string;
  /** Markdown: what to review or decide (links, bullets, short code are fine). */
  body?: string;
  /** Button labels, most likely answer first. */
  options?: string[];
  /** Show a text box for a free-form reply. */
  allowReply?: boolean;
  replyPlaceholder?: string;
  /** Files to show with a preview and an Open button (the artifact being reviewed). */
  files?: FilePreview[];
};

const fence = (path: string, text: string) => {
  if (/\.(md|markdown)$/i.test(path)) return text;
  const lang = (path.match(/\.([a-z0-9]+)$/i)?.[1] ?? "").toLowerCase();
  return "```" + lang + "\n" + text.replace(/```/g, "ˋˋˋ") + "\n```";
};

const CATALOG = "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json";

export function buildAskCard(surfaceId: string, input: AskInput): any[] {
  const options = (input.options ?? []).map((o) => String(o).slice(0, 40)).filter(Boolean).slice(0, 4);
  const allowReply = input.allowReply ?? options.length === 0;
  const components: any[] = [
    { id: "root", component: "Card", child: "col" },
  ];
  const col: string[] = [];
  if (input.title) {
    components.push({ id: "title", component: "Text", text: `### ${String(input.title).slice(0, 120)}` });
    col.push("title");
  }
  if (input.body) {
    components.push({ id: "body", component: "Text", text: String(input.body).slice(0, 4000) });
    col.push("body");
  }
  (input.files ?? []).slice(0, 5).forEach((f, i) => {
    const name = f.path.split("/").pop() || f.path;
    const dir = f.path.slice(0, f.path.length - name.length);
    components.push(
      { id: `file${i}`, component: "Card", child: `file${i}Col` },
      { id: `file${i}Col`, component: "Column", children: [`file${i}Head`, `file${i}Body`] },
      { id: `file${i}Head`, component: "Row", children: [`file${i}Name`, `file${i}Open`], align: "center" },
      { id: `file${i}Name`, component: "Column", children: [`file${i}Title`, `file${i}Dir`], weight: 1 },
      { id: `file${i}Title`, component: "Text", text: `**${name.replace(/[*_`[\]]/g, "\\$&")}**` },
      { id: `file${i}Dir`, component: "Text", variant: "caption", text: dir || " " },
      { id: `file${i}OpenTxt`, component: "Text", text: "Open" },
      {
        id: `file${i}Open`,
        component: "Button",
        variant: "borderless",
        child: `file${i}OpenTxt`,
        action: { event: { name: OPEN_FILE, context: { path: f.path, hostId: f.hostId ?? "" } } },
      },
      f.kind === "image"
        ? { id: `file${i}Body`, component: "Image", url: f.url, description: name, fit: "contain", variant: "largeFeature" }
        : { id: `file${i}Body`, component: "Text", text: fence(f.path, f.preview) },
    );
    col.push(`file${i}`);
  });
  if (allowReply) {
    components.push({
      id: "reply",
      component: "TextField",
      label: "Your reply",
      variant: "longText",
      placeholder: input.replyPlaceholder ?? "Feedback, answers, changes…",
      value: { "@path": "/reply" },
    });
    col.push("reply");
  }
  const buttons: string[] = [];
  options.forEach((label, i) => {
    components.push({ id: `opt${i}Txt`, component: "Text", text: label });
    components.push({
      id: `opt${i}`,
      component: "Button",
      variant: i === 0 ? "primary" : "default",
      child: `opt${i}Txt`,
      action: { event: { name: ASK_CHOICE, context: { choice: label } } },
    });
    buttons.push(`opt${i}`);
  });
  if (allowReply) {
    components.push({ id: "sendTxt", component: "Text", text: options.length ? "Send reply" : "Send" });
    components.push({
      id: "send",
      component: "Button",
      variant: options.length ? "borderless" : "primary",
      child: "sendTxt",
      checks: [{ condition: { call: "required", args: { value: { "@path": "/reply" } } }, message: "Type a reply first" }],
      action: { event: { name: ASK_REPLY, context: { reply: { "@path": "/reply" } } } },
    });
    buttons.unshift("send"); // reply link sits left of the choice buttons
  }
  if (buttons.length) {
    components.push({ id: "actions", component: "Row", children: buttons, justify: "end" });
    col.push("actions");
  }
  components.splice(1, 0, { id: "col", component: "Column", children: col });
  return [
    { version: "1.0", createSurface: { surfaceId, catalogId: CATALOG } },
    { version: "1.0", updateComponents: { surfaceId, components } },
    { version: "1.0", updateDataModel: { surfaceId, path: "/", value: { reply: "" } } },
  ];
}

/**
 * Guess whether an agent's final message is waiting on the user, and which quick answers fit.
 * ponytail: keyword heuristic (no model available to plugins); returns null when unsure.
 */
export function detectWaitingOnUser(text: string | null | undefined): { options: string[] } | null {
  if (!text) return null;
  const tail = text.trim().slice(-350);
  const asks = /\?/.test(tail) || /\b(let me know|waiting (on|for) (you|your)|tell me (what|which|if|how)|once you('ve| have)?)\b/i.test(tail);
  const review = /\b(review(ed)?|approv(e|al)|sign[- ]?off|confirm|look (it )?over|check|finali[sz]e)\b/i.test(tail);
  const proceed = /\b(should I|want me to|would you like me to|shall I|ok(ay)? to (proceed|continue)|go ahead)\b/i.test(tail);
  if (review && (asks || /\b(please|you)\b/i.test(tail))) return { options: ["Approve", "Request changes"] };
  if (proceed && asks) return { options: ["Yes, go ahead", "No"] };
  if (asks) return { options: [] };
  return null;
}
