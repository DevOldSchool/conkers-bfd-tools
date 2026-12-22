import { Icon } from "../Icon/Icon.tsx";
import { useEffect, useRef, useState } from "react";
import { modelViewer } from "../../studio/desktopViewer.ts";

// Thumbnails are read-only source previews. Defer work until a result scrolls
// into view. The model renderer already has a bounded cache of these poses.
export function AssetThumbnail({
  image,
  model,
  kind,
}: {
  image?: string | null;
  model?: string | null;
  kind?: string;
}) {
  const [preview, setPreview] = useState<{
      image: string;
      src: string | null;
    }>(),
    ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!image && !model) {
      return;
    }

    let active = true;
    const element = ref.current!;
    const observer = new IntersectionObserver(async ([entry]) => {
      if (!entry.isIntersecting) {
        return;
      }

      observer.disconnect();
      if (model) {
        modelViewer().thumbnail(element);
        return;
      }

      if (!image) {
        return;
      }

      // A missing preview should leave the asset selectable.
      let imageUrl: string | null = null;
      try {
        const texture = await modelViewer().texture(image);
        imageUrl = texture?.src || null;
      } catch {
        // Fall through to the same placeholder as a missing texture.
      }

      if (active) {
        setPreview({ image, src: imageUrl });
      }
    });
    observer.observe(element);
    return () => {
      active = false;
      observer.disconnect();
    };
  }, [image, model]);

  const current = image && preview?.image === image ? preview : undefined;
  return (
    <span
      className="asset-thumbnail"
      ref={ref}
      data-thumb={model}
      key={model ?? image}
    >
      {!model && current?.src ? (
        <img src={current.src} alt="" />
      ) : !model && (!image || current?.src === null) ? (
        <Icon
          name={
            ["sound", "sample", "sequence", "stream"].includes(kind ?? "")
              ? "AudioLines"
              : kind === "route"
                ? "Activity"
                : "Boxes"
          }
        />
      ) : null}
    </span>
  );
}
