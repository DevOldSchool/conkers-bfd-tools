import type { Project } from "../src/studio/types.ts";
export interface DesktopReply {
  current?: Project;
  saved?: Project;
  undo?: string;
  redo?: string;
  windows?: unknown[];
  /** Textures the user is editing. The project does not have these edits. */
  unstagedTextures?: string[];
  unavailable?: boolean;
  png?: string;
}
import { createConnection } from "node:net";
import { requireThat } from "../src/studio/catalog.ts";
export async function request(
  path: string | undefined,
  query: Record<string, unknown>,
): Promise<DesktopReply> {
  requireThat(
    path,
    "No desktop connection. Use --connect with an enabled local session.",
    "UNAVAILABLE",
  );
  const socket = createConnection({ path });
  socket.setTimeout(30000, () =>
    socket.destroy(
      Error("Editor stopped responding. Refresh before retrying."),
    ),
  );
  try {
    socket.write(JSON.stringify(query) + "\n");
    let bytes = 0;
    const parts = [];
    for await (const chunk of socket) {
      bytes += chunk.length;
      requireThat(bytes <= 300 * 1024 * 1024, "Reply too large");
      parts.push(chunk);
    }
    requireThat(bytes, "Desktop disconnected", "UNAVAILABLE");
    const result = JSON.parse(Buffer.concat(parts).toString());
    if (result.error)
      throw Object.assign(Error(result.error.message), result.error);
    return result;
  } finally {
    socket.destroy();
  }
}
