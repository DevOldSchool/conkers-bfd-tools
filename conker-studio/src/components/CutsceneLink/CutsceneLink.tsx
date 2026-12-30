import { openCutscene } from "../../studio/scenes/openCutscene.ts";
import { cutsceneName } from "../../studio/scripts/referenceNames.ts";
import { useStudio } from "../../studio/StudioContext.ts";
import type { Asset } from "../../studio/types.ts";
import { AssetLink } from "../AssetLink/AssetLink.tsx";
import { Button } from "../Button/Button.tsx";

/** Opens another cutscene, or the commands of a script without a camera. */
export function CutsceneLink({ script }: { script: Asset }) {
  const studio = useStudio(),
    words = cutsceneName(script),
    label = words ? `${script.label} · ${words}` : script.label;
  // A separate window has no scene of its own to play it in.
  if (!script.cameras || studio.panel)
    return <AssetLink id={script.id}>{label}</AssetLink>;
  return (
    <Button
      icon="Film"
      className="navigation-link"
      title="Watch in Scenes"
      onClick={() => studio.run(() => openCutscene(studio, script))}
    >
      {label}
    </Button>
  );
}
