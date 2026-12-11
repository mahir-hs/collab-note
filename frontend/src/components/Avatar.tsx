import type { User } from "../types";

function textColor(hex: string): string {
  const n = parseInt(hex.replace("#", ""), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return r * 0.299 + g * 0.587 + b * 0.114 > 160 ? "#1a1816" : "#ffffff";
}

export function Avatar({ user, label }: { user: User; label?: string }) {
  return (
    <span
      className="avatar"
      style={{ background: user.color, color: textColor(user.color) }}
      title={label ?? user.username}
      role="img"
      aria-label={label ?? user.username}
    >
      {user.username.slice(0, 2).toUpperCase()}
    </span>
  );
}

export function PresenceBar({ users, me }: { users: User[]; me: string }) {
  const ordered = [...users].sort((a, b) => Number(b.id === me) - Number(a.id === me));
  return (
    <ul className="presence" aria-label="People in this note">
      {ordered.map((u) => (
        <li key={u.id}>
          <Avatar user={u} label={u.id === me ? `You (${u.username})` : u.username} />
        </li>
      ))}
    </ul>
  );
}
