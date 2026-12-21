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
  recover: "Recovery available",
};

export type PromptName = "first" | "name" | "recover" | "leave" | "unsaved";
export type DialogName = Exclude<keyof typeof dialogTitles, PromptName>;
