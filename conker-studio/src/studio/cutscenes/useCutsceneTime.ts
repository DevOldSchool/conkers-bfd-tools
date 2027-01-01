import { useSyncExternalStore } from "react";
import type { Cutscene } from "../scenes/cutscene.ts";
import { useStudio } from "../StudioContext.ts";

const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
/** The tab holds the time, which changes with every frame that plays. */
export function timeChanged() {
  for (const listener of listeners) listener();
}

/** The tick that the open cutscene is at, for what is outside its timeline. */
export function useCutsceneTime({ start, length }: Cutscene) {
  const { tab } = useStudio();
  return useSyncExternalStore(subscribe, () =>
    Math.floor(Math.min(tab.cutsceneTime ?? start, length)),
  );
}
