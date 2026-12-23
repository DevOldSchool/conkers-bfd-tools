import type { ReactElement } from "react";
import { ModalDialog } from "../../components/ModalDialog/ModalDialog.tsx";
import { useStudio } from "../StudioContext.ts";
import { MeshInspector } from "../models/MeshInspector.tsx";
import { Runtime } from "../runtime/Runtime.tsx";
import { PlacementDialog } from "../scenes/PlacementDialog.tsx";
import { Changes } from "../inspector/Changes.tsx";
import { Events } from "../inspector/Events.tsx";
import { References } from "../inspector/References.tsx";
import { AgentAccessDialog } from "./AgentAccessDialog.tsx";
import { AssetSearchDialog } from "./AssetSearchDialog.tsx";
import { AudioImportDialog } from "./AudioImportDialog.tsx";
import { CommandPaletteDialog } from "./CommandPaletteDialog.tsx";
import { MissingSelectionDialog } from "./MissingSelectionDialog.tsx";
import { ProblemsDialog } from "./ProblemsDialog.tsx";
import { ProjectMenuDialog } from "./ProjectMenuDialog.tsx";
import { ProjectPrompt } from "./ProjectPrompt.tsx";
import { PromoteReviewsDialog } from "./PromoteReviewsDialog.tsx";
import { SettingsDialog } from "./SettingsDialog.tsx";
import { TextureAdjustDialog } from "./TextureAdjustDialog.tsx";
import { TextureImportDialog } from "./TextureImportDialog.tsx";
import { TexturePackDialog } from "./TexturePackDialog.tsx";
import { UnstagedEditsDialog } from "./UnstagedEditsDialog.tsx";
import { dialogTitles, type DialogName } from "./dialogTitles.ts";

function DialogContent({ name }: { name: DialogName }): ReactElement {
  const studio = useStudio();
  switch (name) {
    case "assets":
      return <AssetSearchDialog />;
    case "placeAsset":
      return <AssetSearchDialog placing />;
    case "commands":
      return <CommandPaletteDialog />;
    case "project":
      return <ProjectMenuDialog />;
    case "changes":
      return <Changes />;
    case "promote":
      return <PromoteReviewsDialog />;
    case "runtime":
      return <Runtime />;
    case "missing":
      return <MissingSelectionDialog />;
    case "placement":
      return <PlacementDialog />;
    case "mesh":
      return <MeshInspector />;
    case "layout":
      return <SettingsDialog />;
    case "packs":
      return <TexturePackDialog />;
    case "batch":
      return <TextureImportDialog />;
    case "adjust":
      return <TextureAdjustDialog />;
    case "unstaged":
      return <UnstagedEditsDialog />;
    case "audioBatch":
      return <AudioImportDialog />;
    case "mcp":
      return <AgentAccessDialog />;
    case "issues":
      return <ProblemsDialog />;
    case "logic":
      return studio.traceID ? (
        <Events key={studio.traceID} row={studio.catalog.get(studio.traceID)} />
      ) : (
        <ProblemsDialog />
      );
    case "events":
      return studio.selected ? (
        <Events row={studio.selected} />
      ) : (
        <ProblemsDialog />
      );
    case "refs": {
      const { selected, row } = studio;
      if (!selected || !row) {
        return <ProblemsDialog />;
      }
      return (
        <>
          <h3>{selected.label}</h3>
          <References id={selected.id} />
          {selected.kind === "route" && <References id={row.id} />}
        </>
      );
    }
  }
}

export function StudioDialog() {
  const studio = useStudio();
  const name = studio.prompt?.type ?? studio.modal;
  if (!name) {
    return null;
  }

  const close = () =>
    studio.prompt ? studio.answer(false) : studio.open(null);
  return (
    <ModalDialog title={dialogTitles[name]} onClose={close}>
      {studio.prompt ? (
        <ProjectPrompt />
      ) : (
        studio.modal && <DialogContent name={studio.modal} />
      )}
      <div role="status">
        {studio.isMessageForDialog && !studio.isError && studio.message}
      </div>
      <div role="alert" className="error-message">
        {studio.isMessageForDialog && studio.isError && studio.message}
      </div>
    </ModalDialog>
  );
}
