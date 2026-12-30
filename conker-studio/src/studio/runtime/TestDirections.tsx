import { sceneName } from "../catalog.ts";
import { useStudio } from "../StudioContext.ts";
import { scriptScenes } from "../scripts/scriptScenes.ts";
import type { Asset } from "../types.ts";
import { SceneDirections } from "./SceneDirections.tsx";
import { isMultiplayerEvent, opensDirectly } from "./runtime.ts";

/** Where a test started from a script opens, or how to reach that script. */
export function TestDirections({ row }: { row?: Asset }) {
  const tried = useStudio().testScript;
  if (!tried) return null;
  const scenes = scriptScenes(tried);
  const isShown = row?.id === tried.id;
  if (tried.kind === "script" && opensDirectly(tried))
    return (
      <p>
        It goes straight to{" "}
        {isShown ? "this cutscene" : <b>Cutscene {tried.native}</b>} in{" "}
        {sceneName(tried.scene)}. The story up to there has not happened, so the
        scene can look different, and the game does not go on with it
        afterwards.
      </p>
    );
  if (isMultiplayerEvent(tried))
    return (
      <p>
        <b>{tried.title}</b> belongs to a multiplayer match. Start that match
        from the game&apos;s menu.
      </p>
    );
  if (!scenes.length)
    return (
      <p>
        The game opens at its menu, because no scene loads <b>{tried.title}</b>{" "}
        directly.
      </p>
    );
  if (!opensDirectly(tried)) return <SceneDirections scenes={scenes} />;
  return (
    <p>
      It goes straight to {isShown ? "this script" : <b>{tried.title}</b>}
      {scenes.length === 1 && ` in ${sceneName(scenes[0])}`}, with the story up
      to there already done. Some scripts wait for something to happen first.
    </p>
  );
}
