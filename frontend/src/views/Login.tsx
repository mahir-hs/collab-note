import { useState, type FormEvent } from "react";
import { ApiError, login } from "../api";
import { saveSession } from "../auth";

const USERNAME = /^[A-Za-z0-9_-]{2,24}$/;
const HINT = "2-24 characters: letters, numbers, - and _";

export function Login() {
  const [username, setUsername] = useState("");
  const [touched, setTouched] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const invalid = touched && !USERNAME.test(username);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setTouched(true);
    if (!USERNAME.test(username)) return;
    setBusy(true);
    setServerError(null);
    try {
      saveSession(await login(username));
    } catch (err) {
      setServerError(err instanceof ApiError ? err.message : "Something went wrong");
      setBusy(false);
    }
  }

  return (
    <main className="login">
      <form className="card login-card" onSubmit={submit} noValidate>
        <h1>CollabNote</h1>
        <p className="muted">Write together, in real time. Pick a name to get started.</p>
        <label htmlFor="username">Username</label>
        <input
          id="username"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          onBlur={() => setTouched(true)}
          autoComplete="username"
          autoFocus
          aria-invalid={invalid}
          aria-describedby="username-hint"
        />
        <p id="username-hint" className={invalid ? "hint error" : "hint"}>
          {HINT}
        </p>
        {serverError && (
          <p className="error" role="alert">
            {serverError}
          </p>
        )}
        <button className="btn primary" type="submit" disabled={busy}>
          {busy ? "Signing in..." : "Continue"}
        </button>
      </form>
    </main>
  );
}
