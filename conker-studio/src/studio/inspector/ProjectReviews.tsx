import { useStudio } from "../StudioContext.ts";
import { AssetLink } from "../../components/AssetLink/AssetLink.tsx";
import { Button } from "../../components/Button/Button.tsx";

export function ProjectReviews() {
  const studio = useStudio();
  if (!studio.session) return null;
  const { saved, current } = studio.session;
  const ids = [
    ...new Set([
      ...Object.keys(current.reviews || {}),
      ...Object.keys(saved.reviews || {}),
    ]),
  ];
  if (!ids.length) return null;
  return (
    <>
      <h4>Project reviews · Excluded from packages</h4>
      {ids.map((id) => {
        const before = saved.reviews?.[id],
          now = current.reviews?.[id],
          target = "review:" + id;
        const dirty = JSON.stringify(now) !== JSON.stringify(before);
        return (
          <section key={id} className="record-card">
            <AssetLink id={id}>{now?.name || id}</AssetLink>
            <small>
              {id} · {dirty ? "Pending" : "Saved"} · {(now || before).author}
            </small>
            {now ? (
              <>
                <p>{now.tags}</p>
                <p>{now.description}</p>
              </>
            ) : (
              <p>Removed from project</p>
            )}
            {dirty && (
              <Button
                disabled={studio.panel || studio.busy || studio.readOnly}
                onClick={() =>
                  studio.edit("Revert review", [
                    { target, value: before || null },
                  ])
                }
              >
                Revert review
              </Button>
            )}
            {now && (
              <Button
                disabled={studio.panel || studio.busy || studio.readOnly}
                onClick={() =>
                  studio.edit("Remove review", [{ target, value: null }])
                }
              >
                Remove project review
              </Button>
            )}
          </section>
        );
      })}
    </>
  );
}
