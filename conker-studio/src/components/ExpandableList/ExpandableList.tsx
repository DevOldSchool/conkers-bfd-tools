import { Button } from "../Button/Button.tsx";
import { useState, type ReactNode } from "react";

const initialLimit = 70;
const pageSize = 100;

export function ExpandableList<T>({
  rows,
  render,
  empty = "No results. Try a different search.",
  pagination,
}: {
  rows: readonly T[];
  render: (item: T, index: number) => ReactNode;
  empty?: ReactNode;
  pagination?: { limit: number; onChange: (limit: number) => void };
}) {
  const [localLimit, setLocalLimit] = useState(initialLimit);
  if (!rows.length) {
    return <p>{empty}</p>;
  }

  const limit = pagination?.limit ?? localLimit;
  const setLimit = pagination?.onChange ?? setLocalLimit;
  return (
    <>
      {rows.slice(0, limit).map(render)}
      {rows.length > limit && (
        <Button onClick={() => setLimit(limit + pageSize)}>
          Show more · {rows.length - limit} left
        </Button>
      )}
    </>
  );
}
