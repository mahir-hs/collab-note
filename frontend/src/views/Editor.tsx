import { useEffect, useRef, useState } from "react";
import { renameDocument } from "../api";
import { PresenceBar } from "../components/Avatar";
import { StatusPill } from "../components/StatusPill";
import { createSocket } from "../socket";
import type { User } from "../types";
import { useCollabDocument, type SocketLike } from "../useCollabDocument";

export function Editor({ docId, user, token }: { docId: string; user: User; token: string }) {
  const [socket, setSocket] = useState<SocketLike | null>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const { status, users, title, error, notice, dismissNotice } = useCollabDocument(docId, socket, textarea);

  useEffect(() => {
    const s = createSocket(token);
    setSocket(s);
    return () => {
      s.disconnect();
    };
  }, [token]);

  const notFound = error !== null && /not.?found/i.test(error);

  return (
    <main className="editor">
      <header className="editor-bar">
        <a className="back" href="#/">
          &larr; All notes
        </a>
        <TitleField docId={docId} serverTitle={title} />
        <div className="editor-meta">
          <PresenceBar users={users} me={user.id} />
          <StatusPill status={status} />
        </div>
      </header>
      {notice && (
        <div className="card notice" role="status" aria-live="polite">
          <p>{notice}</p>
          <button className="btn ghost" onClick={dismissNotice}>
            Dismiss
          </button>
        </div>
      )}
      {error && (
        <div className="card notice" role="alert">
          <p>{notFound ? "This note does not exist or was deleted." : error}</p>
          <a className="btn" href="#/">
            Back to all notes
          </a>
        </div>
      )}
      <div className="paper" hidden={error !== null}>
        <label htmlFor="body" className="sr-only">
          Note content
        </label>
        <textarea
          id="body"
          ref={textarea}
          className="writing"
          readOnly={status !== "live"}
          spellCheck
          placeholder={status === "live" ? "Start writing..." : ""}
        />
      </div>
    </main>
  );
}

export function TitleField({ docId, serverTitle }: { docId: string; serverTitle: string | null }) {
  const [saved, setSaved] = useState("");
  const [value, setValue] = useState("");
  const [failed, setFailed] = useState(false);
  const editing = useRef(false);

  useEffect(() => {
    if (serverTitle !== null) {
      setSaved(serverTitle);
      if (!editing.current) setValue(serverTitle);
    }
  }, [serverTitle]);

  async function commit() {
    const next = value.trim();
    if (!next || next === saved) {
      editing.current = false;
      return setValue(saved);
    }
    try {
      await renameDocument(docId, next);
      setSaved(next);
      setValue(next);
      setFailed(false);
    } catch {
      setValue(saved);
      setFailed(true);
    } finally {
      editing.current = false;
    }
  }

  return (
    <div className="title-field">
      <label htmlFor="title" className="sr-only">
        Note title
      </label>
      <input
        id="title"
        className="title-input"
        value={value}
        maxLength={100}
        disabled={serverTitle === null}
        onChange={(e) => setValue(e.target.value)}
        onFocus={() => (editing.current = true)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") {
            setValue(saved);
            e.currentTarget.blur();
          }
        }}
      />
      {failed && (
        <span className="error" role="alert">
          Could not rename
        </span>
      )}
    </div>
  );
}
