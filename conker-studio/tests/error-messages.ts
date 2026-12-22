// An error stays on screen until the same action works. Other successes must
// not hide it, because the failed work still needs attention.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import type { Session } from "../src/studio/project.ts";
import type { Project } from "../src/studio/types.ts";

// Vite supplies the package worker. No test here builds a package.
registerHooks({
  load: (url, context, nextLoad) =>
    url.includes("?worker")
      ? {
          format: "module",
          source: "export default class {}",
          shortCircuit: true,
        }
      : nextLoad(url, context),
});

let saveError = "";
Object.assign(globalThis, {
  localStorage: { getItem: () => null, setItem() {} },
  window: {
    __TAURI_INTERNALS__: {
      invoke: async () => {
        if (saveError) throw saveError;
        return "saved";
      },
    },
  },
});
const { StudioController } =
  await import("../src/studio/controller/StudioController.ts");

const studio = new StudioController();
const fail = (action: "import" | "edit", message: string) =>
  studio.run(() =>
    studio.attempt(action, () => {
      throw Error(message);
    }),
  );
const succeed = (action: "import" | "edit") =>
  studio.run(() => studio.attempt(action, () => undefined));

await fail("import", "Wrong image");
assert.equal(studio.message, "Wrong image");
await succeed("edit");
assert.equal(studio.message, "Wrong image", "An unrelated success hid it");
await studio.run(() => studio.attempt("import", () => false));
assert.equal(studio.message, "Wrong image", "A cancelled retry hid it");
await succeed("import");
assert.equal(studio.message, "");
assert.equal(studio.isError, false);

await fail("import", "Wrong image");
studio.fail(Error("Something else"));
await succeed("import");
assert.equal(studio.message, "Something else");

studio.disk = { handle: 0, expected: "saved" };
studio.session = {
  current: { name: "Demo", revision: 1 } as Project,
  dirty: true,
} as Session;
saveError = "Studio can’t write to this location.";
await studio.run(studio.save);
assert.equal(
  studio.message,
  "“Demo” wasn’t saved. Studio can’t write to this location.",
);
assert.equal(studio.failedAction, "save");
await succeed("edit");
assert.equal(studio.failedAction, "save");
saveError = "";
await studio.run(studio.save);
assert.equal(studio.message, "Saved revision 1");
assert.equal(studio.failedAction, null);
studio.dismissMessage();
console.log("Errors stay until the same action succeeds");
