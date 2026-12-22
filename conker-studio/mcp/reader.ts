import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { requireThat } from "../src/studio/catalog.ts";

export interface ReaderCommand {
  command: string;
  args: string[];
}

const maxFrameBytes = 128 * 1024 * 1024;
const stopGraceMs = 5000;

// One native reader process. Responses arrive in request order as a binary
// little-endian length followed by exactly that many bytes.
export class NativeReader {
  /** Settles once the process has ended and its messages have been read. */
  readonly closed: Promise<void>;
  private readonly proc: ChildProcessWithoutNullStreams;
  private readonly chunks: AsyncIterator<Buffer>;
  private buffered: Buffer = Buffer.alloc(0);
  private reason = "";
  private stopped = false;
  private exited = false;

  constructor(
    { command, args }: ReaderCommand,
    onProgress: (percent: number) => void,
  ) {
    const proc = spawn(command, args, {
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });
    this.proc = proc;
    this.chunks = proc.stdout[Symbol.asyncIterator]();
    this.closed = new Promise((resolve) => {
      proc.once("close", () => resolve());
      proc.once("error", (error: NodeJS.ErrnoException) => {
        this.exited = true;
        this.reason ||= "Could not start it (" + error.code + ")";
        proc.stdout.destroy();
        resolve();
      });
    });
    proc.once("exit", () => (this.exited = true));
    // A dead reader also ends stdout, which is where the failure is reported.
    proc.stdin.on("error", () => {});
    createInterface({ input: proc.stderr }).on("line", (line) => {
      const progress = /^Progress (\d+)/.exec(line);
      if (progress) onProgress(Number(progress[1]));
      const failure = /^Catalogue unavailable: (.+)/.exec(line);
      if (failure) this.reason = failure[1].slice(0, 300);
    });
  }

  get alive() {
    return !this.stopped && !this.exited;
  }

  // Closed pipes let the reader leave by itself and remove its temporary
  // folder. A reader that is still busy after the grace period is killed.
  stop() {
    if (this.stopped) return;
    this.stopped = true;
    this.proc.stdin.end();
    this.proc.stdout.destroy();
    const timer = setTimeout(() => this.proc.kill(), stopGraceMs);
    void this.closed.then(() => clearTimeout(timer));
  }

  /** Callers must wait for one request to settle before sending the next. */
  request(key: string) {
    this.proc.stdin.write(key + "\n");
    return this.frame();
  }

  async frame() {
    const header = await this.take(4);
    const length = new DataView(header.buffer).getUint32(0, true);
    requireThat(length > 0, "Missing asset", "NOT_FOUND");
    if (length > maxFrameBytes) {
      // The next frame can no longer be located, so this process is unusable.
      this.stop();
      requireThat(false, "Oversized asset", "IMPORT_FAILED");
    }
    return this.take(length);
  }

  private async take(length: number) {
    const data = new Uint8Array(length);
    for (let offset = 0; offset < length;) {
      if (!this.buffered.length) this.buffered = await this.nextChunk();
      const size = Math.min(length - offset, this.buffered.length);
      data.set(this.buffered.subarray(0, size), offset);
      this.buffered = this.buffered.subarray(size);
      offset += size;
    }
    return data;
  }

  private async nextChunk() {
    // Destroying stdout rejects a pending read. Report both cases the same way.
    const chunk = await this.chunks.next().catch(() => null);
    if (chunk && !chunk.done) return chunk.value;
    if (!this.stopped) {
      this.stop();
      // The explanation on stderr can arrive after stdout ends.
      await this.closed;
    }
    throw Object.assign(
      Error(
        this.reason
          ? "Reader stopped: " + this.reason
          : "Reader stopped. Check the US image, pack and cache, then try again.",
      ),
      { code: "IMPORT_FAILED" },
    );
  }
}
