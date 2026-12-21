import { Worker, isMainThread, parentPort } from "node:worker_threads";
import { runJob, workerTools } from "../src/studio/pack/pack-job.ts";

if (!isMainThread && parentPort)
  parentPort.once("message", (input) => {
    runJob(input, (message, transfer) =>
      parentPort!.postMessage(message, transfer),
    );
  });
export const { buildPack, verifyPack } = workerTools(
  () => new Worker(new URL(import.meta.url)),
);
