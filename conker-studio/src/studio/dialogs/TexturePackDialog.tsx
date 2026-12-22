import { useStudio } from "../StudioContext.ts";
import { AssetLink } from "../../components/AssetLink/AssetLink.tsx";
import { Button } from "../../components/Button/Button.tsx";
import { Checkbox } from "../../components/Checkbox/Checkbox.tsx";
import { ExpandableList } from "../../components/ExpandableList/ExpandableList.tsx";

export function TexturePackDialog() {
  const studio = useStudio(),
    stack = studio.catalog.layers;
  const { local, order, disabled, conflicts } = stack;
  const change = (order: string[], disabled: string[]) =>
    studio.texturePacks.setPackOrder(order, disabled);
  function move(from: number, to: number) {
    const next = order.slice();
    [next[from], next[to]] = [next[to], next[from]];
    return change(next, disabled);
  }
  const locked =
    studio.readOnly || studio.busy || !!studio.job || studio.secondary;
  return (
    <>
      <p>
        The first enabled pack with a match supplies HD. Project overrides take
        precedence on the Project layer.
      </p>
      {studio.secondary ? (
        <p>Manage packs in the main window.</p>
      ) : (
        <>
          <Button
            primary
            disabled={locked}
            onClick={async () => {
              if (await studio.projects.ensureWritableProject()) {
                studio.open("packs");
                await studio.texturePacks.attachTexturePack();
              }
            }}
          >
            Add or locate pack…
          </Button>
          {studio.job && <p>{studio.job.label}</p>}
        </>
      )}
      {order.map((id, i) => {
        const pack = local.get(id),
          isEnabled = !disabled.includes(id);
        return (
          <section key={id} className="record-card">
            <Checkbox
              disabled={locked}
              checked={isEnabled}
              onChange={() =>
                studio.run(() =>
                  change(
                    order,
                    isEnabled
                      ? [...disabled, id]
                      : disabled.filter((packId) => packId !== id),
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
                    order.filter((packId) => packId !== id),
                    disabled.filter((packId) => packId !== id),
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
        render={(row) => (
          <div key={row.id}>
            <AssetLink id={row.id} />
            <small>{row.candidates.map((pack) => pack.name).join(" → ")}</small>
          </div>
        )}
        empty="No overlaps between enabled packs."
      />
    </>
  );
}
