import { useMemo } from "react";
import { AssetLink } from "../../components/AssetLink/AssetLink.tsx";
import { Button } from "../../components/Button/Button.tsx";
import { CutsceneLink } from "../../components/CutsceneLink/CutsceneLink.tsx";
import { ExpandableList } from "../../components/ExpandableList/ExpandableList.tsx";
import { useStudio } from "../StudioContext.ts";
import type { Asset } from "../types.ts";
import { clock, type Cutscene } from "../scenes/cutscene.ts";
import { cutsceneNeighbors, cutsceneUses } from "../scenes/cutsceneLinks.ts";

/** What a cutscene uses, what starts it and what follows it. */
export function CutsceneLinks({
  script,
  cutscene,
  jump,
}: {
  script: Asset;
  cutscene: Cutscene;
  jump: (time: number) => void;
}) {
  const { catalog } = useStudio(),
    uses = useMemo(
      () => cutsceneUses(catalog, script, cutscene),
      [catalog, script, cutscene],
    ),
    { next, before } = cutsceneNeighbors(catalog, script);
  return (
    <div className="cutscene-links">
      <section>
        <h4>Started by</h4>
        <ExpandableList
          rows={before}
          empty="No event script plays it with a fixed number."
          render={(row) =>
            row.kind === "script" ? (
              <CutsceneLink key={row.id} script={row} />
            ) : (
              <AssetLink key={row.id} id={row.id} />
            )
          }
        />
      </section>
      {next && (
        <section>
          <h4>Continues with</h4>
          <CutsceneLink script={next} />
        </section>
      )}
      {uses.map(({ title, rows }) => (
        <section key={title}>
          <h4>{title}</h4>
          <ExpandableList
            rows={rows}
            render={({ id, name, time }, index) => (
              <div className="cutscene-use" key={index}>
                <Button
                  aria-label={`Go to ${clock(time)}, ${name}`}
                  onClick={() => jump(time)}
                >
                  {clock(time)}
                </Button>
                {id ? (
                  <AssetLink id={id}>{name}</AssetLink>
                ) : (
                  <span>{name}</span>
                )}
              </div>
            )}
          />
        </section>
      ))}
    </div>
  );
}
