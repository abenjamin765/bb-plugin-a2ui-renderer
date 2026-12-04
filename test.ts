// Run: node --test test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyDataModelUpdates } from "./data-model.ts";

test("partial update keeps user edits and applies the agent's change", () => {
  const saved = { form: { name: "Ada" }, agents: [{ status: "running" }] };
  const next = applyDataModelUpdates(structuredClone(saved), [{ path: "/agents", value: [{ status: "blocked" }] }]);
  assert.deepEqual(next, { form: { name: "Ada" }, agents: [{ status: "blocked" }] });
});

test("root update replaces, missing value deletes, missing parents are created", () => {
  assert.deepEqual(applyDataModelUpdates({ a: 1 }, [{ path: "/", value: { b: 2 } }]), { b: 2 });
  assert.deepEqual(applyDataModelUpdates({ a: 1, b: 2 }, [{ path: "/a" }]), { b: 2 });
  assert.deepEqual(applyDataModelUpdates({}, [{ path: "/x/y", value: 3 }]), { x: { y: 3 } });
});

import { buildTeamBoard } from "./team-board.ts";

test("team board maps statuses, counts, and escapes titles", () => {
  const now = Date.parse("2026-12-01T12:00:00Z");
  const msgs = buildTeamBoard("thr_coord", [
    { id: "thr_a", title: "Engineer [x](evil)", status: "active", updatedAt: now - 120_000 },
    { id: "thr_b", title: "Critic", status: "idle", needsInput: true },
    { id: "thr_c", titleFallback: "Fixer", status: "error" },
  ], { now });
  const model = msgs[2].updateDataModel.value;
  assert.equal(msgs[0].createSurface.surfaceId, "team-board-thr_coord");
  assert.deepEqual(model.agents.map((a: any) => a.status), ["running", "needs you", "failed"]);
  assert.equal(model.agents[0].name, "[Engineer \\[x\\]\\(evil\\)](/threads/thr_a)");
  assert.equal(model.agents[0].meta, "2m ago");
  assert.equal(model.summary, "1 running · 1 need you · 1 failed");
});

import { buildAskCard } from "./ask-card.ts";

test("ask card: options become buttons, reply box defaults on when no options", () => {
  const ids = (m: any[]) => m[1].updateComponents.components.map((c: any) => c.id);
  const withOpts = buildAskCard("ask-1", { title: "Review plan", body: "Details", options: ["Approve", "Request changes"] });
  assert.ok(ids(withOpts).includes("opt0") && ids(withOpts).includes("opt1"));
  assert.ok(!ids(withOpts).includes("reply"));
  const replyOnly = buildAskCard("ask-2", { title: "What should the title be?" });
  assert.ok(ids(replyOnly).includes("reply") && ids(replyOnly).includes("send"));
});

import { detectWaitingOnUser } from "./ask-card.ts";
import { buildDiagramMessages, checkDiagram } from "./diagram.ts";

test("diagram validates graph references and renders through A2UI", () => {
  const input = { surfaceId: "flow-1", title: "Request flow", kind: "workflow", nodes: [
    { id: "ask", label: "Ask" }, { id: "answer", label: "Answer", detail: "Checked answer" },
  ], edges: [{ from: "ask", to: "answer", label: "result" }] };
  const checked = checkDiagram(input);
  assert.ok("diagram" in checked);
  if (!("diagram" in checked)) return;
  const messages = buildDiagramMessages(checked.diagram);
  assert.equal(messages[1]?.updateComponents?.components[0]?.component, "Diagram");
  assert.equal(messages[0]?.createSurface?.surfaceId, "flow-1");
  const invalid = checkDiagram({ ...input, edges: [{ from: "ask", to: "missing" }] });
  assert.ok("error" in invalid);
  if ("error" in invalid) assert.match(invalid.error, /missing node/);
});

test("detects messages that wait on the user", () => {
  assert.deepEqual(detectWaitingOnUser("Draft saved. Please check that the commands match."), { options: ["Approve", "Request changes"] });
  assert.deepEqual(detectWaitingOnUser("Tests pass. Want me to open a PR?"), { options: ["Yes, go ahead", "No"] });
  assert.deepEqual(detectWaitingOnUser("Which approach do you prefer?"), { options: [] });
  assert.equal(detectWaitingOnUser("Done. All 12 tests pass and the PR is merged."), null);
  assert.deepEqual(detectWaitingOnUser("Does this work for you, or would you like a different tone? I'll finalize it once you've reviewed it."), { options: ["Approve", "Request changes"] });
  assert.equal(detectWaitingOnUser("I reviewed the logs and fixed the flaky test. Committed as abc123."), null);
  assert.equal(detectWaitingOnUser(null), null);
});

test("review card frames each file with an Open action", () => {
  const m = buildAskCard("review-t", { title: "", body: "**The agent asks:** ok?", files: [{ path: "/tmp/a.md", hostId: "h", kind: "text", preview: "# A" }, { path: "/x/b.ts", hostId: "h", kind: "text", preview: "x" }], options: ["Approve"] });
  const comps = m[1].updateComponents.components;
  assert.equal(comps.find((c: any) => c.id === "file0").component, "Card");
  assert.equal(comps.find((c: any) => c.id === "file0Open").action.event.name, "open_file");
  assert.equal(comps.find((c: any) => c.id === "file1Body").text, "```ts\nx\n```");
  assert.equal(comps.find((c: any) => c.id === "file0Body").text, "# A");
});

import { readFilePreview } from "./file-preview.ts";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("review card renders PNG bytes as an image instead of text", () => {
  const dir = mkdtempSync(join(tmpdir(), "a2ui-image-test-"));
  try {
    const path = join(dir, "sample.png");
    writeFileSync(path, Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"));
    const preview = readFilePreview(path);
    assert.equal(preview.kind, "image");
    if (preview.kind !== "image") return;
    const card = buildAskCard("image-review", { title: "Review", files: [preview] });
    const image = card[1].updateComponents.components.find((c: any) => c.id === "file0Body");
    assert.equal(image.component, "Image");
    assert.match(image.url, /^data:image\/png;base64,/);
    assert.equal(image.fit, "contain");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
