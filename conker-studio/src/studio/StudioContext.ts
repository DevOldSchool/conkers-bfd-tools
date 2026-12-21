import { createContext, useContext } from "react";
import type { StudioController } from "./controller/StudioController.ts";
export const StudioContext = createContext<StudioController | null>(null);

export function useStudio(): StudioController {
  const controller = useContext(StudioContext);
  if (!controller) {
    throw Error("Studio provider missing");
  }

  return controller;
}
