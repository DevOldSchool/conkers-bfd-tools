import { useStudio } from "../../studio/StudioContext.ts";
import { useRef, type ButtonHTMLAttributes } from "react";
import { useRestoredFocus } from "../useRestoredFocus.ts";
import { Icon, type IconName } from "../Icon/Icon.tsx";

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  icon?: IconName;
  active?: boolean;
  primary?: boolean;
};

export function Button({
  icon,
  children,
  onClick,
  active,
  primary,
  className = "",
  ...attrs
}: ButtonProps) {
  const studio = useStudio();
  const button = useRef<HTMLButtonElement>(null);
  useRestoredFocus(button, !!attrs.disabled);
  return (
    <button
      ref={button}
      type="button"
      className={"studio-button " + className + (primary ? " primary" : "")}
      aria-pressed={active}
      {...attrs}
      onClick={onClick && ((event) => studio.run(() => onClick(event)))}
    >
      {icon && <Icon name={icon} />}
      {children}
    </button>
  );
}
