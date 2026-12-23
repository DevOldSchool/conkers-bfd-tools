import { useLayoutEffect, useRef } from "react";

const gap = 12;
// Messages sit in the middle of the view, above the controls along its lower
// edge. Those controls belong to the viewer or change with the workspace.
const viewSelector =
  "#desk .stage, #desk .comparison, #desk .browse, .workspace-content, .package-builder";
export const viewControls = ".dock, .scene-viewport + .studio-toolbar";
const messageControls = viewControls + ", .model-paint-tools, .pixel-readout";

const findVisible = (selector: string) =>
  [...document.querySelectorAll<HTMLElement>(selector)].filter(
    (element) => element.offsetWidth > 0,
  );

/** Places an element above the lowest controls of the open view. */
export function useMessagePosition(controls = messageControls) {
  const container = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    let observed: HTMLElement | null = null;
    const observer = new ResizeObserver(place);
    function place() {
      const [view] = findVisible(viewSelector);
      if (!view || !container.current) return;
      // The viewer replaces its view when it draws its layout again.
      if (view !== observed) {
        observer.disconnect();
        observer.observe(view);
        observed = view;
      }
      const bounds = view.getBoundingClientRect();
      const edge = Math.min(
        bounds.bottom,
        ...findVisible(controls).map(
          (element) => element.getBoundingClientRect().top,
        ),
      );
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
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", place);
    };
  });
  return container;
}
