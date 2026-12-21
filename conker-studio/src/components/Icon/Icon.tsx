import { icons } from "./icons.ts";

export type IconName = keyof typeof icons;

export function Icon({ name }: { name: IconName }) {
  // Only the bundled SVG definitions are allowed to supply markup.
  return (
    <span
      aria-hidden="true"
      className="studio-icon"
      dangerouslySetInnerHTML={{ __html: icons[name] }}
    />
  );
}
