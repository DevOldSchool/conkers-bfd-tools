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
  const c = useStudio(),
    t = c.tab,
    layout = c.layout,
    list = useRef<HTMLDivElement>(null);
  const Content = [null, Textures, AudioWorkspace, SceneWorkspace, Builder][
    c.space
  ];
  useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = t.scroll;
    if (c.space === 1 || c.space === 2 || c.space === 3) {
      list.current
        ?.querySelector('.asset-row[aria-pressed="true"]')
        ?.scrollIntoView({ block: "nearest" });
    }
  }, [t.uid, t.id, t.query, t.kind, t.category, t.status]);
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
        onScroll={(e) => (t.scroll = e.currentTarget.scrollTop)}
      >
        {c.space === 3 ? (
          <SceneObjectTree />
        ) : c.space === 4 ? (
          <BuilderLeft />
        ) : (
          <AssetLibrary />
        )}
      </aside>
      <PanelSplitter side="left" />
      {Content && <Content key={t.uid + (c.space === 2 ? t.id : "")} />}
      <PanelSplitter side="right" />
      <aside className="workspace-inspector" hidden={layout.hideRight}>
        <Inspector />
      </aside>
    </div>
  );
}
