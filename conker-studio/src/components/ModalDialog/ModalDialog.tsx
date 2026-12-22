import { Button } from "../Button/Button.tsx";
import { Toolbar } from "../Toolbar/Toolbar.tsx";
import { useLayoutEffect, useRef, type ReactNode } from "react";

export function ModalDialog({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    const field = dialog.querySelector<HTMLInputElement>(
      'input:not([type="checkbox"])',
    );
    field?.focus();
    // A suggested value, such as a project name, is replaced by typing.
    field?.select();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      className="studio-dialog studio-ui"
      ref={ref}
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <Toolbar>
        <h3>{title}</h3>
        <span className="flexible-spacer" />
        <Button aria-label="Close" icon="X" onClick={onClose} />
      </Toolbar>
      <div className="dialog-body">{children}</div>
    </dialog>
  );
}
