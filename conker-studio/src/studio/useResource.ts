import { useEffect, useState, type DependencyList } from "react";

export function useResource<T>(
  load: () => Promise<T> | T,
  deps: DependencyList,
) {
  const [state, set] = useState<{ value?: T; error?: string }>({});
  useEffect(() => {
    let active = true;
    set({});
    Promise.resolve()
      .then(load)
      .then((value) => active && set({ value }))
      .catch(
        (error) =>
          active &&
          set({
            error: error instanceof Error ? error.message : String(error),
          }),
      );
    return () => {
      active = false;
    };
  }, deps);
  return state;
}
