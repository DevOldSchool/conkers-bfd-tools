import PackageWorker from "./pack-worker.ts?worker&inline";
import { workerTools } from "./pack-job.ts";

export const { buildPack, verifyPack } = workerTools(() => new PackageWorker());
