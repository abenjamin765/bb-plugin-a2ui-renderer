/** Apply updateDataModel messages ({path, value}; no value = delete) to a saved model. */
export function applyDataModelUpdates(model: unknown, updates: any[]): unknown {
  let root: any = model;
  for (const u of updates) {
    const path: string = u.path ?? "/";
    if (path === "/" || path === "") { root = u.value; continue; }
    const keys = path.split("/").filter(Boolean);
    if (root === null || typeof root !== "object") root = {};
    let node = root;
    for (const k of keys.slice(0, -1)) {
      if (node[k] === null || typeof node[k] !== "object") node[k] = {};
      node = node[k];
    }
    const last = keys[keys.length - 1];
    if (u.value === undefined) delete node[last];
    else node[last] = u.value;
  }
  return root;
}
