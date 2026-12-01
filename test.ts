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
