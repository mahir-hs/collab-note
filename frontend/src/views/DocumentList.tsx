import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ApiError, createDocument, deleteDocument, listDocuments } from "../api";
import { timeAgo } from "../time";
import type { DocumentSummary } from "../types";

type Load = { state: "loading" } | { state: "error"; message: string } | { state: "ready"; docs: DocumentSummary[] };

const message = (err: unknown) => (err instanceof ApiError ? err.message : "Something went wrong");

export function DocumentList() {
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState("");
  const [confirming, setConfirming] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const refresh = useCallback(() => {
    setLoad({ state: "loading" });
    listDocuments().then(
      (docs) => setLoad({ state: "ready", docs }),
      (err) => setLoad({ state: "error", message: message(err) }),
    );
  }, []);

  useEffect(refresh, [refresh]);

  async function create(e: FormEvent) {
    e.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) return;
    try {
      const doc = await createDocument(trimmed);
      location.hash = `#/doc/${doc.id}`;
    } catch (err) {
      setActionError(message(err));
    }
  }

  async function remove(id: string) {
    try {
      await deleteDocument(id);
      setConfirming(null);
      setLoad((l) => (l.state === "ready" ? { state: "ready", docs: l.docs.filter((d) => d.id !== id) } : l));
    } catch (err) {
      setActionError(message(err));
    }
  }

  return (
    <main className="page">
      <div className="page-head">
        <h1>Your notes</h1>
        {creating ? (
          <form className="inline-form" onSubmit={create}>
            <label htmlFor="new-title" className="sr-only">
              Note title
            </label>
            <input
              id="new-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={100}
              placeholder="Note title"
              autoFocus
            />
            <button className="btn primary" type="submit" disabled={!title.trim()}>
              Create
            </button>
            <button className="btn" type="button" onClick={() => setCreating(false)}>
              Cancel
            </button>
          </form>
        ) : (
          <button className="btn primary" onClick={() => setCreating(true)}>
            New note
          </button>
        )}
      </div>

      {actionError && (
        <p className="error" role="alert">
          {actionError}
        </p>
      )}

      {load.state === "loading" && (
        <ul className="grid" aria-busy="true" aria-label="Loading notes">
          {[0, 1, 2].map((i) => (
            <li key={i} className="card skeleton" aria-hidden="true" />
          ))}
        </ul>
      )}

      {load.state === "error" && (
        <div className="card notice" role="alert">
          <p>{load.message}</p>
          <button className="btn" onClick={refresh}>
            Try again
          </button>
        </div>
      )}

      {load.state === "ready" && load.docs.length === 0 && (
        <div className="card notice">
          <p>No notes yet. Create your first one to start writing.</p>
        </div>
      )}

      {load.state === "ready" && load.docs.length > 0 && (
        <ul className="grid">
          {load.docs.map((doc) => (
            <li key={doc.id} className="card doc-card">
              <a className="doc-link" href={`#/doc/${doc.id}`}>
                <h2>{doc.title}</h2>
                <p className="muted">Updated {timeAgo(doc.updatedAt)}</p>
              </a>
              {confirming === doc.id ? (
                <div className="confirm" role="group" aria-label={`Delete ${doc.title}?`}>
                  <span>Delete this note?</span>
                  <button className="btn danger" onClick={() => remove(doc.id)}>
                    Confirm delete
                  </button>
                  <button className="btn" onClick={() => setConfirming(null)}>
                    Keep
                  </button>
                </div>
              ) : (
                <button className="btn ghost" onClick={() => setConfirming(doc.id)} aria-label={`Delete ${doc.title}`}>
                  Delete
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
