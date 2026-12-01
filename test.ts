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
