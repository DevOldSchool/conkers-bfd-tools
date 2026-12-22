import { useStudio } from "../StudioContext.ts";
import { PanelSplitter } from "./PanelSplitter.tsx";
import React, { useLayoutEffect, useRef } from "react";
import { Inspector } from "./Inspector.tsx";
import { AudioWorkspace } from "../audio/AudioWorkspace.tsx";
import { Textures } from "../textures/Textures.tsx";
import { SceneWorkspace } from "../scenes/SceneWorkspace.tsx";
import { SceneObjectTree } from "../scenes/SceneObjectTree.tsx";
import { Builder } from "../pack/Builder.tsx";
import { BuilderLeft } from "../pack/BuilderLeft.tsx";
import { AssetLibrary } from "./AssetLibrary.tsx";

export function WorkspaceLayout() {
  const studio = useStudio(),
    tab = studio.tab,
    layout = studio.layout,
    list = useRef<HTMLDivElement>(null);
  const Content = [null, Textures, AudioWorkspace, SceneWorkspace, Builder][
    studio.space
  ];
  useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = tab.scroll;
    if (studio.space === 1 || studio.space === 2 || studio.space === 3) {
      list.current
        ?.querySelector('.asset-row[aria-pressed="true"]')
        ?.scrollIntoView({ block: "nearest" });
    }
  }, [tab.uid, tab.id, tab.query, tab.kind, tab.category, tab.status]);
  return (
    <div
      className="workspace-layout"
      style={
        {
          "--sl": layout.hideLeft ? "0px" : layout.left + "px",
          "--sr": layout.hideRight ? "0px" : layout.right + "px",
        } as React.CSSProperties
      }
    >
      <aside
        className="asset-library"
        hidden={layout.hideLeft}
        ref={list}
        onScroll={(event) => (tab.scroll = event.currentTarget.scrollTop)}
      >
        {studio.space === 3 ? (
          <SceneObjectTree />
        ) : studio.space === 4 ? (
          <BuilderLeft />
        ) : (
          <AssetLibrary />
        )}
      </aside>
      <PanelSplitter side="left" />
      {Content && (
        <Content key={tab.uid + (studio.space === 2 ? tab.id : "")} />
      )}
      <PanelSplitter side="right" />
      <aside className="workspace-inspector" hidden={layout.hideRight}>
        <Inspector />
      </aside>
    </div>
  );
}
