import { useStudio } from "../StudioContext.ts";
import { Button } from "../../components/Button/Button.tsx";
import { PanelSplitter } from "./PanelSplitter.tsx";
import React, { useEffect, useLayoutEffect, useRef } from "react";
import { Inspector } from "./Inspector.tsx";
import { AudioWorkspace } from "../audio/AudioWorkspace.tsx";
import { Textures } from "../textures/Textures.tsx";
import { SceneWorkspace } from "../scenes/SceneWorkspace.tsx";
import { SceneObjectTree } from "../scenes/SceneObjectTree.tsx";
import { CutsceneLibrary } from "../cutscenes/CutsceneLibrary.tsx";
import { CutsceneWorkspace } from "../cutscenes/CutsceneWorkspace.tsx";
import { Builder } from "../pack/Builder.tsx";
import { ScriptLibrary } from "../scripts/ScriptLibrary.tsx";
import { ScriptWorkspace } from "../scripts/ScriptWorkspace.tsx";
import {
  builderSpace,
  cutsceneSpace,
  sceneSpace,
  scriptSpace,
} from "../catalog.ts";
import { BuilderLeft } from "../pack/BuilderLeft.tsx";
import { AssetLibrary } from "./AssetLibrary.tsx";
import { crampedWidth, isPanelHidden } from "./sidePanels.ts";

export function WorkspaceLayout() {
  const studio = useStudio(),
    tab = studio.tab,
    layout = studio.layout,
    list = useRef<HTMLDivElement>(null),
    content = useRef<HTMLDivElement>(null);
  const Content = [
    null,
    Textures,
    AudioWorkspace,
    SceneWorkspace,
    CutsceneWorkspace,
    ScriptWorkspace,
    Builder,
  ][studio.space];
  useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = tab.scroll;
    if (studio.space !== builderSpace) {
      list.current
        ?.querySelector('.asset-row[aria-pressed="true"]')
        ?.scrollIntoView({ block: "nearest" });
    }
  }, [tab.uid, tab.id, tab.query, tab.kind, tab.category, tab.status]);
  useEffect(() => {
    const isCramped = matchMedia(crampedWidth);
    isCramped.addEventListener("change", studio.update);
    return () => isCramped.removeEventListener("change", studio.update);
  }, [studio]);
  const isLeftHidden = isPanelHidden(studio, "hideLeft"),
    isRightHidden = isPanelHidden(studio, "hideRight");
  function skipLibrary() {
    content.current
      ?.querySelector<HTMLElement>(
        ":is(.workspace-content, .package-builder) :is(button, input, select):enabled",
      )
      ?.focus();
  }
  return (
    <div
      ref={content}
      className="workspace-layout"
      style={
        {
          "--sl": isLeftHidden ? "0px" : layout.left + "px",
          "--sr": isRightHidden ? "0px" : layout.right + "px",
        } as React.CSSProperties
      }
    >
      <aside
        className="asset-library"
        hidden={isLeftHidden}
        ref={list}
        onScroll={(event) => (tab.scroll = event.currentTarget.scrollTop)}
      >
        <Button className="skip-link" onClick={skipLibrary}>
          Skip the list
        </Button>
        {studio.space === sceneSpace ? (
          <SceneObjectTree />
        ) : studio.space === cutsceneSpace ? (
          <CutsceneLibrary />
        ) : studio.space === builderSpace ? (
          <BuilderLeft />
        ) : studio.space === scriptSpace ? (
          <ScriptLibrary />
        ) : (
          <AssetLibrary />
        )}
      </aside>
      <PanelSplitter side="left" />
      {Content && (
        <Content key={tab.uid + (studio.space === 2 ? tab.id : "")} />
      )}
      <PanelSplitter side="right" />
      <aside className="workspace-inspector" hidden={isRightHidden}>
        <Inspector />
      </aside>
    </div>
  );
}
