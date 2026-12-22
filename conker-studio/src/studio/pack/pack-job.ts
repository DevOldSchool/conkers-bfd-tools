import { packTools, renderPack } from "./pack.ts";

// Workers receive data only. The caller rechecks the active revision before
// choosing a destination and publishing the finished bytes.
type Job = Parameters<typeof renderPack>[0];
type Result = Awaited<ReturnType<typeof renderPack>>;
type Reply =
  | { result: Result; error?: never }
  | {
      error: { message: string; code?: string; field?: string };
      result?: never;
    }
  | { progress: number; total: number; result?: never; error?: never };
interface NodeWorker {
  on(event: "message", listener: (reply: Reply) => void): void;
  once(event: "error" | "exit", listener: (outcome: unknown) => void): void;
  postMessage(job: Job): void;
  terminate(): void;
}
export async function runJob(
  input: Job,
  send: (message: Reply, transfer?: ArrayBuffer[]) => void,
) {
  try {
    const result = await renderPack(input, null, (progress, total) =>
      send({ progress, total }),
    );
    send({ result }, [result.bytes.buffer]);
  } catch (error) {
    const failure = error as Error & { code?: string; field?: string };
    send({
      error: {
        message: failure.message || String(failure),
        code: failure.code,
        field: failure.field,
      },
    });
  }
}

export function workerTools(create: () => Worker | NodeWorker) {
  return packTools(
    (job, signal, onProgress) =>
      new Promise((resolve, reject) => {
        const worker = create();
        let finished = false;
        function finish(error: unknown, result?: Result) {
          if (finished) return;
          finished = true;
          signal?.removeEventListener("abort", abort);
          worker.terminate();
          if (error) reject(error);
          else resolve(result!);
        }
        const abort = () => finish(signal?.reason);
        const receive = (message: Reply) => {
          if (finished) return;
          if (message.error)
            finish(
              Object.assign(new Error(message.error.message), message.error),
            );
          else if (message.result) finish(null, message.result);
          else onProgress?.(message.progress, message.total);
        };
        try {
          signal?.addEventListener("abort", abort, { once: true });
          if (signal?.aborted) return abort();
          if ("on" in worker) {
            worker.on("message", receive);
            worker.once("error", finish);
            worker.once("exit", () =>
              finish(Error("Package worker exited before verification")),
            );
          } else {
            worker.onmessage = (event) => receive(event.data);
            worker.onerror = (event) =>
              finish(Error(event.message || "Package worker unavailable"));
            worker.onmessageerror = () =>
              finish(Error("Cannot read the verified package"));
          }
          worker.postMessage(job);
        } catch (error) {
          finish(error);
        }
      }),
  );
}
