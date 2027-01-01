// Stands in for the native reader without a ROM. The text of the --catalogue
// file selects the behaviour: "fail", "hang" or the source ID to report.
import fs from "node:fs";
import { createInterface } from "node:readline";
import type { Data, NativeIndex } from "../src/studio/types.ts";

const rom = process.argv[process.argv.indexOf("--catalogue") + 1];
const mode = fs.readFileSync(rom, "utf8");
const input = createInterface({ input: process.stdin });

function header(length: number) {
  const bytes = Buffer.alloc(4);
  bytes.writeUInt32LE(length);
  return bytes;
}
function send(body: string | Buffer) {
  const bytes = Buffer.from(body);
  process.stdout.write(Buffer.concat([header(bytes.length), bytes]));
}
async function sendInPieces(body: string) {
  const bytes = Buffer.concat([header(body.length), Buffer.from(body)]);
  for (const byte of bytes) {
    process.stdout.write(Uint8Array.of(byte));
    await new Promise((resolve) => setTimeout(resolve, 2));
  }
}

if (mode === "fail") {
  process.stderr.write("Progress 1\nCatalogue unavailable: Unsupported ROM\n");
  process.exit(1);
}
if (mode === "hang") {
  const temporary = rom + ".tmp";
  fs.mkdirSync(temporary);
  process.stderr.write("Progress 5\n");
  input.once("close", () => {
    fs.rmdirSync(temporary);
    process.exit(1);
  });
} else {
  const data: Data = {
    sourceId: mode,
    items: {},
    png: [],
    problems: [],
    hashes: {},
  };
  const index: NativeIndex = {
    source: mode,
    issues: [],
    textures: [],
    pictures: [],
    audio: [],
    logic: [],
    scenes: [],
    tables: {},
    actors: [],
    motions: {},
    faces: {},
    attachments: {},
    part_motions: {},
    level_faces: {},
    level_decals: {},
    pinned: {},
    scene_alpha: {},
  };
  process.stderr.write("Progress 50\n");
  send(JSON.stringify(data));
  send(JSON.stringify(index));
  for await (const key of input) {
    if (key === "missing") process.stdout.write(header(0));
    else if (key === "oversized") process.stdout.write(header(0xffffffff));
    else if (key === "pieces") await sendInPieces("in pieces");
    else if (key === "pid") send(String(process.pid));
    else if (key === "crash") {
      // Stop halfway through a reply.
      process.stdout.write(Buffer.concat([header(100), Buffer.from("half")]));
      process.stdout.end(() => process.exit(1));
      break;
    } else send("asset " + key);
  }
}
