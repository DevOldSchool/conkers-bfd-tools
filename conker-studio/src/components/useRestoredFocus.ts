import { useLayoutEffect, useRef, type RefObject } from "react";

/**
 * Keeps the keyboard position on a control that is disabled while Studio works.
 * Browsers drop focus from a disabled control and do not give it back.
 */
export function useRestoredFocus(
  control: RefObject<HTMLElement | null>,
  isDisabled: boolean,
) {
  const wasDisabled = useRef(isDisabled);
  const hadFocus = useRef(false);
  // Read this while rendering. Focus is already gone once the control updates.
  if (isDisabled && !wasDisabled.current) {
    hadFocus.current = document.activeElement === control.current;
  }

  useLayoutEffect(() => {
    wasDisabled.current = isDisabled;
    if (isDisabled) {
      return;
    }

    if (hadFocus.current && isFocusLost()) {
      control.current?.focus();
    }

    hadFocus.current = false;
  }, [isDisabled]);
}

export function isFocusLost() {
  const active = document.activeElement;
  return (
    !active || active === document.body || active.matches("dialog, :disabled")
  );
}
