import { Component, type ReactNode } from "react";

// Shown in place of the workspaces, so it cannot rely on the Studio context.
export function StudioFailure({ error }: { error: unknown }) {
  return (
    <section className="studio-failure studio-ui" role="alert">
      <h2>Studio could not show its workspaces</h2>
      <p>{error instanceof Error ? error.message : String(error)}</p>
      <p>
        Edits in an open project are kept for recovery. Reload, then open the
        project again to restore them.
      </p>
      <button type="button" onClick={() => location.reload()}>
        Reload Studio
      </button>
    </section>
  );
}

export class StudioErrorBoundary extends Component<
  { onError: (error: unknown) => void; children: ReactNode },
  { error?: unknown; hasFailed: boolean }
> {
  state = { hasFailed: false, error: undefined };
  static getDerivedStateFromError(error: unknown) {
    return { hasFailed: true, error };
  }
  componentDidCatch(error: unknown) {
    this.props.onError(error);
  }
  render() {
    return this.state.hasFailed ? (
      <StudioFailure error={this.state.error} />
    ) : (
      this.props.children
    );
  }
}
