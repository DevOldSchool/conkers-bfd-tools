import type { ReactNode } from "react";
import { useStudio } from "../../studio/StudioContext.ts";
import { Button } from "../Button/Button.tsx";

export function AssetLink({
  id,
  part,
  time,
  nativeEvent,
  children,
}: {
  id: string;
  part?: number;
  time?: number;
  nativeEvent?: string;
  children?: ReactNode;
}) {
  const studio = useStudio(),
    record = studio.catalog.records.get(id);
  return (
    <Button
      icon="ArrowUpRight"
      className="navigation-link"
      disabled={!record}
      title={record ? id : "Unresolved " + id}
      onClick={() => studio.navigate({ id, part, time, nativeEvent })}
    >
      {children || record?.label || id}
    </Button>
  );
}
