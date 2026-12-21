import { runJob } from "./pack-job.ts";

self.onmessage = ({ data }: MessageEvent<Parameters<typeof runJob>[0]>) =>
  runJob(data, (message, transfer) => self.postMessage(message, { transfer }));
