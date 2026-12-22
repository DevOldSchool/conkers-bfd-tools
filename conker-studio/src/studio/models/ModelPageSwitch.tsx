import { useStudio } from "../StudioContext.ts";
import { SegmentedControl } from "../../components/SegmentedControl/SegmentedControl.tsx";
import { modelViewer } from "../desktopViewer.ts";

export function ModelPageSwitch() {
  const studio = useStudio();
  const pages = modelViewer().pages;
  return (
    <SegmentedControl
      values={pages.map(({ label }) => label)}
      value={pages.find(({ page }) => page === studio.tab.page)?.label ?? ""}
      onChange={(label) =>
        modelViewer().show(pages.find((entry) => entry.label === label)!.page)
      }
    />
  );
}
