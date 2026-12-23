export const creditsTitle = "Credits & Licenses";

export const dialogTitles = {
  leave: "End active sessions?",
  promote: "Promote personal details",
  runtime: "Recomp playtest",
  missing: "Unavailable selection",
  mesh: "Mesh inspector",
  audioBatch: "Batch audio import",
  placeAsset: "Choose a model",
  placement: "Preview placement",
  logic: "Script inspector",
  packs: "Texture packs",
  batch: "Batch PNG import",
  adjust: "Batch color adjustment",
  project: "Project",
  assets: "Assets",
  commands: "Commands",
  changes: "Project changes",
  issues: "Problems & output",
  refs: "References",
  events: "Scripts & events",
  layout: "Settings & layout",
  mcp: "Agent access",
  first: "Create or open a project",
  name: "New project",
  unsaved: "Unsaved changes",
  drafts: "Close with unstaged edits?",
  unstaged: "Unstaged texture edits",
  discardDrafts: "Discard texture edits?",
  replaceAgent: "Replace the agent’s version?",
  recover: "Recovery available",
  recoverDrafts: "Recover texture edits?",
};

export type PromptName =
  | "first"
  | "name"
  | "recover"
  | "leave"
  | "unsaved"
  | "drafts"
  | "discardDrafts"
  | "replaceAgent"
  | "recoverDrafts";
export type DialogName = Exclude<keyof typeof dialogTitles, PromptName>;
