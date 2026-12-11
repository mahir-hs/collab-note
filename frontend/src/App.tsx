import { useEffect, useState } from "react";
import { clearSession, useSession } from "./auth";
import { Avatar } from "./components/Avatar";
import { DocumentList } from "./views/DocumentList";
import { Editor } from "./views/Editor";
import { Login } from "./views/Login";

const DOC_ROUTE = /^#\/doc\/([^/]+)$/;

function useHash(): string {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const onChange = () => setHash(location.hash);
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);
  return hash;
}

export function parseDocId(hash: string): string | undefined {
  const raw = DOC_ROUTE.exec(hash)?.[1];
  if (raw === undefined) return undefined;
  try {
    return decodeURIComponent(raw);
  } catch {
    return undefined;
  }
}

export function App() {
  const session = useSession();
  const hash = useHash();

  if (!session) return <Login />;

  const docId = parseDocId(hash);

  return (
    <>
      <header className="topbar">
        <a className="brand" href="#/">
          CollabNote
        </a>
        <div className="topbar-user">
          <Avatar user={session.user} />
          <span>{session.user.username}</span>
          <button
            className="btn ghost"
            onClick={() => {
              clearSession();
              location.hash = "#/";
            }}
          >
            Log out
          </button>
        </div>
      </header>
      {docId ? (
        <Editor key={docId} docId={docId} user={session.user} token={session.token} />
      ) : (
        <DocumentList />
      )}
    </>
  );
}
