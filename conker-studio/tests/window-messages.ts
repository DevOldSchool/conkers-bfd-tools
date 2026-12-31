// A secondary window sends edits to the main window and waits for its answer.
import assert from "node:assert/strict";
import type { StudioController } from "../src/studio/controller/StudioController.ts";

interface Posted {
  target: string;
  message: { type: string; token: string; revision?: number; error?: string };
}
const posted: Posted[] = [];
let windowLabel = "view-1";
let isDisconnected = false;
let deliver!: (event: { from: string; message: object }) => void;
const internals = {
  transformCallback: () => 1,
  unregisterCallback() {},
  async invoke(
    command: string,
    args: Posted & { channel: { onmessage: typeof deliver } },
  ) {
    if (command === "join_views") {
      deliver = (event) => args.channel.onmessage(event);
      return windowLabel;
    }

    assert.equal(command, "post_view");
    if (isDisconnected) {
      throw Error("Window closed");
    }

    posted.push(args);
  },
};
Object.assign(globalThis, {
  window: { __TAURI_INTERNALS__: internals },
  document: { querySelector: () => null, querySelectorAll: () => [] },
});
const { connectViews } = await import("../src/studio/windows.ts");

function createStudio(fields: object) {
  const failures: unknown[] = [];
  const studio = {
    project: { id: "fixture" },
    revision: 3,
    catalog: { layers: { local: new Map() } },
    update() {},
    fail: (error: unknown) => failures.push(error),
    run: (action: () => Promise<unknown>) =>
      action().catch((error) => failures.push(error)),
    ...fields,
  } as unknown as StudioController;
  return { studio, failures };
}
const settle = () => new Promise((resolve) => setTimeout(resolve));

// Each reply settles only the request that carries its token.
const secondary = createStudio({});
await connectViews(secondary.studio);
assert.equal(secondary.studio.secondary, true);
posted.length = 0;
const accepted = secondary.studio.relay("edit", "Move", []);
const rejected = secondary.studio.relay("save");
const outcome = assert.rejects(rejected, { message: "Read only" });
await settle();
const [first, second] = posted.map((entry) => entry.message);
assert.equal(first.revision, 3);
deliver({ from: "main", message: { type: "reply", token: "unknown" } });
deliver({
  from: "main",
  message: { type: "reply", token: second.token, error: "Read only" },
});
deliver({ from: "main", message: { type: "reply", token: first.token } });
await outcome;
assert.equal(await accepted, true);

// A cutscene opens in the main window, at the time and row that were chosen.
const destination = {
  space: 4,
  id: "script:2:3",
  timeline: { time: 420, row: "track:9" },
};
await secondary.studio.mainNavigate(destination);
const request = posted.at(-1)!;
assert.equal(request.target, "main");

// A main window that cannot be reached is an error, not a silent wait.
isDisconnected = true;
await assert.rejects(secondary.studio.relay("save"), {
  message: "Window closed",
});
isDisconnected = false;

// The main window reports an edit that it skipped instead of confirming it.
windowLabel = "main";
const results = [true, false];
const visited: object[] = [];
const main = createStudio({
  navigate: async (target: object) => visited.push(target),
  session: { assert() {}, undo: [], redo: [] },
  edit: async () => results.shift(),
});
await connectViews(main.studio);
main.studio.views.set("view-1", {} as never);
for (const token of ["applied", "skipped"]) {
  posted.length = 0;
  deliver({
    from: "view-1",
    message: { type: "edit", token, id: "fixture", revision: 3 },
  });
  await settle();
  const reply = posted.find((entry) => entry.message.type === "reply")!;
  assert.equal(reply.message.token, token);
  assert.equal(!!reply.message.error, token === "skipped");
}

deliver({ from: "view-1", message: request.message });
await settle();
assert.deepEqual(
  JSON.parse(JSON.stringify(visited)),
  [destination],
  "Nothing of the request may be lost",
);

// Requests to a secondary window return its value.
posted.length = 0;
const remote = main.studio.remoteView({
  action: "selection",
  window: "view-1",
});
await settle();
deliver({
  from: "view-1",
  message: {
    type: "result",
    token: posted[0].message.token,
    value: { id: "a" },
  },
});
assert.deepEqual(await remote, { id: "a" });
assert.deepEqual([...secondary.failures, ...main.failures], []);
console.log("Window messages passed • replies, errors and skipped edits");
