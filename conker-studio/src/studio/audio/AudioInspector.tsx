import { useStudio } from "../StudioContext.ts";
import { AssetLink } from "../../components/AssetLink/AssetLink.tsx";
import { Button } from "../../components/Button/Button.tsx";
import { ExpandableList } from "../../components/ExpandableList/ExpandableList.tsx";
import { PropertyRow } from "../../components/PropertyRow/PropertyRow.tsx";
import { SearchInput } from "../../components/SearchInput/SearchInput.tsx";
import { useState } from "react";
import { AudioOverrideEditor } from "./AudioOverrideEditor.tsx";
import { NativeSubtitleInspector } from "./NativeSubtitleInspector.tsx";

export function AudioInspector() {
  const studio = useStudio(),
    row = studio.catalog.get(studio.tab.id),
    audio = studio.catalog.audioSource(row.id),
    refs = studio.catalog.refs(row.id),
    [query, set] = useState("");
  return (
    <>
      <h4>Source record</h4>
      <h2>{row.label}</h2>
      <PropertyRow label="ID">{row.id}</PropertyRow>
      {audio && (
        <>
          <PropertyRow label="Format">{audio.format}</PropertyRow>
          {audio.rate && (
            <PropertyRow label="Sample rate">
              {audio.rate} Hz · {audio.channels || 1} ch
            </PropertyRow>
          )}
          <PropertyRow label="Loop">
            {audio.loop?.join(" / ") || "None indexed"}
          </PropertyRow>
        </>
      )}
      {row.kind === "sound" && (
        <p>
          Base effect only. Stored flags can change the sample or suppress
          playback.
        </p>
      )}
      {audio?.kind === "sequence" && refs.outgoing.length > 0 && (
        <>
          <h4>Stream triggers</h4>
          <small>
            Sequence times precede listening edits. Use Jump to vocal for
            preview times.
          </small>
          {refs.outgoing.map((edge) => (
            <AssetLink key={edge.event} id={edge.to}>
              {edge.to} · {edge.role}
            </AssetLink>
          ))}
        </>
      )}
      {audio?.kind === "stream" && <NativeSubtitleInspector row={audio} />}
      {audio && audio.frames > 0 && (
        <AudioOverrideEditor row={row} audio={audio} />
      )}
      {audio && audio.cues?.length > 0 && (
        <details>
          <summary>Embedded cues · {audio.cues.length}</summary>
          <p>Post-frame callbacks are separate from script subtitles.</p>
          {audio.cues.map((cue) => (
            <Button
              key={cue}
              onClick={() => {
                studio.stopAudio?.();
                studio.seekAudio?.(cue);
              }}
            >
              {(cue / audio.rate).toFixed(3)} s
            </Button>
          ))}
        </details>
      )}
      {audio?.kind !== "sequence" &&
        refs.outgoing.map((edge) => (
          <AssetLink key={edge.to} id={edge.to}>
            {edge.role} · {edge.to}
          </AssetLink>
        ))}
      <h4>Scripts & events · Callers</h4>
      <h3>What plays this sound?</h3>
      <SearchInput
        value={query}
        placeholder="Filter callers"
        aria-label="Filter callers"
        onChange={(event) => set(event.target.value)}
      />
      <ExpandableList
        rows={refs.incoming.filter((edge) =>
          (edge.from + " " + studio.catalog.get(edge.from).label)
            .toLowerCase()
            .includes(query.toLowerCase()),
        )}
        render={(edge) => (
          <AssetLink
            key={edge.from + "." + edge.event}
            id={edge.from}
            time={edge.time}
          >
            {studio.catalog.get(edge.from).label} · {edge.role} ·{" "}
            {edge.evidence}
          </AssetLink>
        )}
      />
      <p>
        Partial coverage · Stored references cannot confirm playback. Audio is
        preview-only.
      </p>
    </>
  );
}
