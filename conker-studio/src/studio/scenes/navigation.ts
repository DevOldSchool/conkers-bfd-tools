import type { Asset } from "../types.ts";

/** Marks an unused place in a node's list of neighbors. */
const NO_NEIGHBOR = 255;

/** The nodes a node leads to. Scene 38 names one that its graph lacks. */
export function neighborNodes({ scene, node }: Pick<Asset, "scene" | "node">) {
  return (node?.neighbors ?? [])
    .filter((index) => index !== NO_NEIGHBOR)
    .map((index) => ({ index, id: `node:${scene}:${index}` }));
}

const RACES = [50, 51];
const MENU = 29;
/** Their event programs send computer players to nodes. */
const BOT_SCENES = [26, 36, 43, 45, 48, 52, 63];
/** They hold a camera zone of the kind that follows a rail. */
const RAIL_SCENES = [11, 23, 28, 39, 40, 44, 55, 60, 65, 66, 67];

const uses = {
  bots: {
    label: "Computer player route",
    text: "Computer players find their way along these points. They pick the shortest route to a goal.",
  },
  sight: {
    label: "Sight blocker",
    text: "A line between two of these blocks the sight of computer players on the floor of the lower-numbered point. It does not block movement.",
  },
  track: {
    label: "Race track edge",
    text: "One edge of the race track. Racers steer between it and the linked point on the other edge.",
  },
  farTrack: {
    label: "Race track far edge",
    text: "The other edge of the race track.",
  },
  cameraTarget: {
    label: "Race camera target",
    text: "The camera looks here on its flight before the race.",
  },
  finishCamera: {
    label: "Race finish camera",
    text: "The camera follows these points after a racer finishes. The story race probably never uses them.",
  },
  introCamera: {
    label: "Race intro camera",
    text: "The camera flies along these points before the race.",
  },
  menuCamera: {
    label: "Menu camera",
    text: "The menu camera stands at some of these points and looks at others.",
  },
  rail: {
    label: "Camera rail",
    text: "The camera slides along the lines between these points in some camera zones. Characters do not walk here.",
  },
  unknown: {
    label: "Navigation point",
    text: "Nothing in the game is known to go to this point or follow it.",
  },
};
export type NodeUse = keyof typeof uses;
export const describeUse = (use: NodeUse) => uses[use];

const INTRO_GROUP = 6;

/** What reads a node, which depends on its scene as well as its group. */
export function nodeUse(
  { scene, node }: Pick<Asset, "scene" | "node">,
  groupOf: (id: string) => number | undefined,
): NodeUse {
  if (!node) return "unknown";
  const race = RACES.includes(scene),
    bots = BOT_SCENES.includes(scene);
  switch (node.group) {
    case 0:
      return race
        ? "track"
        : bots
          ? "bots"
          : scene === MENU
            ? "menuCamera"
            : "unknown";
    case 1:
      return bots ? "sight" : "unknown";
    case 4:
      if (!race) return "unknown";
      return neighborNodes({ scene, node }).some(
        ({ id }) => groupOf(id) === INTRO_GROUP,
      )
        ? "cameraTarget"
        : "farTrack";
    case 5:
      return race ? "finishCamera" : "unknown";
    case INTRO_GROUP:
      return race ? "introCamera" : "unknown";
    case 7:
      // The camera searches the lowest floor only.
      return RAIL_SCENES.includes(scene) && !node.band ? "rail" : "unknown";
    default:
      return "unknown";
  }
}

const STORY_RACE = 50;
/** Upward speeds, which 7 and up use only when the race runs in reverse. */
const JUMPS = [5, 6, 7, 8, 9];
const FORWARD_JUMPS = [5, 6];

/** What the race reads from a node's last byte. Nothing else reads it. */
export function triggerText(use: NodeUse, scene: number, trigger: number) {
  if (use !== "track" || !trigger) return null;
  if (trigger === 1 || trigger === 2)
    return "Marks one way at a fork, or the direction of the race at its start.";
  if (!JUMPS.includes(trigger)) return "No known use.";
  if (FORWARD_JUMPS.includes(trigger)) return "Makes computer racers jump.";
  return scene === STORY_RACE
    ? "Not used. It is for a reversed race, and this one never is."
    : "Makes computer racers jump in a reversed race.";
}
