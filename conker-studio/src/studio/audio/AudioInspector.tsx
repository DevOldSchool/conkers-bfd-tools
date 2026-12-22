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
  const c = useStudio(),
    r = c.cat.get(c.tab.id),
    a = c.cat.audioSource(r.id),
    refs = c.cat.refs(r.id),
    [query, set] = useState("");
  return (
    <>
      <h4>Source record</h4>
      <h2>{r.label}</h2>
      <PropertyRow label="ID">{r.id}</PropertyRow>
      {a && (
        <>
          <PropertyRow label="Format">{a.format}</PropertyRow>
          {a.rate && (
            <PropertyRow label="Sample rate">
              {a.rate} Hz · {a.channels || 1} ch
            </PropertyRow>
          )}
          <PropertyRow label="Loop">
            {a.loop?.join(" / ") || "None indexed"}
          </PropertyRow>
        </>
      )}
      {r.kind === "sound" && (
        <p>
          Base effect only. Stored flags can change the sample or suppress
          playback.
        </p>
      )}
      {a?.kind === "sequence" && refs.outgoing.length > 0 && (
        <>
          <h4>Stream triggers</h4>
          <small>
            Sequence times precede listening edits. Use Jump to vocal for
            preview times.
          </small>
          {refs.outgoing.map((e) => (
            <AssetLink key={e.event} id={e.to}>
              {e.to} · {e.role}
            </AssetLink>
          ))}
        </>
      )}
      {a?.kind === "stream" && <NativeSubtitleInspector row={a} />}
      {a && a.frames > 0 && <AudioOverrideEditor row={r} a={a} />}
      {a && a.cues?.length > 0 && (
        <details>
          <summary>Embedded cues · {a.cues.length}</summary>
          <p>Post-frame callbacks are separate from script subtitles.</p>
          {a.cues.map((n) => (
            <Button
              key={n}
              onClick={() => {
                c.stopAudio?.();
                c.seekAudio?.(n);
              }}
            >
              {(n / a.rate).toFixed(3)} s
            </Button>
          ))}
        </details>
      )}
      {a?.kind !== "sequence" &&
        refs.outgoing.map((e) => (
          <AssetLink key={e.to} id={e.to}>
            {e.role} · {e.to}
          </AssetLink>
        ))}
      <h4>Scripts & events · Callers</h4>
      <h3>What plays this sound?</h3>
      <SearchInput
        value={query}
        placeholder="Filter callers"
        aria-label="Filter callers"
        onChange={(e) => set(e.target.value)}
      />
      <ExpandableList
        rows={refs.incoming.filter((e) =>
          (e.from + " " + c.cat.get(e.from).label)
            .toLowerCase()
            .includes(query.toLowerCase()),
        )}
        render={(e) => (
          <AssetLink key={e.from + "." + e.event} id={e.from} time={e.time}>
            {c.cat.get(e.from).label} · {e.role} · {e.evidence}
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
