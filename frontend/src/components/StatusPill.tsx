import type { Status } from "../useCollabDocument";

const labels: Record<Status, string> = {
  connecting: "Connecting",
  live: "Live",
  reconnecting: "Reconnecting...",
  offline: "Offline",
};

export function StatusPill({ status }: { status: Status }) {
  return (
    <span className={`pill pill-${status}`} role="status" aria-live="polite">
      <span className="pill-dot" aria-hidden="true" />
      {labels[status]}
    </span>
  );
}
