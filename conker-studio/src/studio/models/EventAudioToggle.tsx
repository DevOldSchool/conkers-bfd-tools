import { useStudio } from "../StudioContext.ts";
import { Icon } from "../../components/Icon/Icon.tsx";
import { createPortal } from "react-dom";
import { auditionEventAudio } from "../audio/auditionEventAudio.ts";

/** Adds event sounds to the viewer's own playback controls. */
export function EventAudioToggle() {
  const studio = useStudio(),
    route = studio.selected,
    controls = document.querySelector("#desk .speed");
  if (!controls || !route?.events?.some((event) => event.sound)) return null;
  return createPortal(
    <button
      type="button"
      className="iconButton event-audio-toggle"
      aria-label="Event audio"
      aria-pressed={studio.audition === route.id}
      title="Play event sounds with the animation"
      onClick={() => studio.run(() => auditionEventAudio(studio))}
    >
      <Icon name="Volume2" />
    </button>,
    controls,
  );
}
