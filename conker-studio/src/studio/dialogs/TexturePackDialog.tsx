import { useStudio } from "../StudioContext.ts";
import { AssetLink } from "../../components/AssetLink/AssetLink.tsx";
import { Button } from "../../components/Button/Button.tsx";
import { Checkbox } from "../../components/Checkbox/Checkbox.tsx";
import { ExpandableList } from "../../components/ExpandableList/ExpandableList.tsx";

export function TexturePackDialog() {
  const c = useStudio(),
    stack = c.cat.layers;
  const { local, order, disabled, conflicts } = stack;
  const change = (order: string[], disabled: string[]) =>
    c.texturePacks.setPackOrder(order, disabled);
  function move(i: number, j: number) {
    const next = order.slice();
    [next[i], next[j]] = [next[j], next[i]];
    return change(next, disabled);
  }
  const locked = c.readOnly || c.busy || !!c.job || c.secondary;
  return (
    <>
      <p>
        The first enabled pack with a match supplies HD. Project overrides take
        precedence on the Project layer.
      </p>
      {c.secondary ? (
        <p>Manage packs in the main window.</p>
      ) : (
        <>
          <Button
            primary
            disabled={locked}
            onClick={async () => {
              if (await c.projects.ensureWritableProject()) {
                c.open("packs");
                await c.texturePacks.attachTexturePack();
              }
            }}
          >
            Add or locate pack…
          </Button>
          {c.job && <p>{c.job.label}</p>}
        </>
      )}
      {order.map((id, i) => {
        const pack = local.get(id),
          on = !disabled.includes(id);
        return (
          <section key={id} className="record-card">
            <Checkbox
              disabled={locked}
              checked={on}
              onChange={() =>
                c.run(() =>
                  change(
                    order,
                    on ? [...disabled, id] : disabled.filter((k) => k !== id),
                  ),
                )
              }
            >
              {i + 1} · {pack?.name || "Missing pack"}
            </Checkbox>
            <small>{id}</small>
            {!pack && (
              <p className="warning-message">
                Missing or changed. The next available pack supplies the
                preview.
              </p>
            )}
            <div className="control-row">
              <Button
                disabled={locked || i === 0}
                onClick={() => move(i, i - 1)}
              >
                Move up
              </Button>
              <Button
                disabled={locked || i === order.length - 1}
                onClick={() => move(i, i + 1)}
              >
                Move down
              </Button>
              <Button
                disabled={locked}
                onClick={() =>
                  change(
                    order.filter((k) => k !== id),
                    disabled.filter((k) => k !== id),
                  )
                }
              >
                Remove
              </Button>
            </div>
          </section>
        );
      })}
      {!order.length && <p>Original textures only.</p>}
      <h4>Overlapping materials · {conflicts.length}</h4>
      <ExpandableList
        rows={conflicts}
        render={(r) => (
          <div key={r.id}>
            <AssetLink id={r.id} />
            <small>{r.candidates.map((x) => x.name).join(" → ")}</small>
          </div>
        )}
        empty="No overlaps between enabled packs."
      />
    </>
  );
}
