/** How to reach the scripts of a finished package, which cannot open a scene. */
export function SceneDirections({ scenes }: { scenes: number[] }) {
  if (!scenes.length) return null;
  return (
    <p>
      Start a new game. Then press <kbd>`</kbd>, or both sticks on a gamepad,
      and choose <b>LOAD SCENE</b>. Set SCENE to{" "}
      {scenes.length === 1 ? scenes[0] : "one of these"} and choose GO.
    </p>
  );
}
