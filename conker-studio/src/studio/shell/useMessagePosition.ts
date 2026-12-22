import { useLayoutEffect, useRef } from "react";

const gap = 12;
// Messages sit in the middle of the view, above the controls along its lower
// edge. Those controls belong to the viewer or change with the workspace.
const viewSelector =
  "#desk .stage, #desk .comparison, #desk .browse, .workspace-content, .package-builder";
const controlsSelector = ".dock, .scene-viewport + .studio-toolbar";

const findVisible = (root: ParentNode, selector: string) =>
  [...root.querySelectorAll<HTMLElement>(selector)].find(
    (element) => element.offsetWidth > 0,
  );

export function useMessagePosition() {
  const container = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    function place() {
      const view = findVisible(document, viewSelector);
      if (!view || !container.current) return;
      const bounds = view.getBoundingClientRect();
      const controls = findVisible(view, controlsSelector);
      const edge = controls?.getBoundingClientRect().top ?? bounds.bottom;
      const { style } = container.current;
      style.setProperty(
        "--message-center",
        bounds.left + bounds.width / 2 + "px",
      );
      style.setProperty("--message-bottom", innerHeight - edge + gap + "px");
      style.setProperty("--message-width", bounds.width - 2 * gap + "px");
    }
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  });
  return container;
}
