import type { ReactNode } from "react";

export function PropertyRow({
  label,
  children,
}: {
  label: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="property-row">
      <span>{label}</span>
      <b>{children}</b>
    </div>
  );
}
