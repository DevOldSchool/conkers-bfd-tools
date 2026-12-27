// The labels the game's own zone inspector prints for each kind, reworded where
// 150A09D0 or 150A11C4 shows what the kind does.
const names = [
  "Camera",
  "Character state",
  "Sound",
  "Neutral",
  "Creatures",
  "Baddy group",
  "Reflection",
  "Music channel",
  "Exit",
  "Light setup",
  "Light control",
  "Context action",
  "Effect",
  "Cutscene",
  "Music",
  "Local ambient light",
  "Directional light",
  "Point glow",
  "Fire",
  "Flak",
  "Bullet",
  "Missile",
  "Disco ball",
  "Laser tube",
  "Local directional light",
  "Audio control",
];
export const triggerKindLabel = (kind: number) => names[kind] ?? "Kind " + kind;
export const triggerKindName = (kind: number) =>
  names[kind] ? `${names[kind]} (kind ${kind})` : triggerKindLabel(kind);
