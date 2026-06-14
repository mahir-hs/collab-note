const API = "http://localhost:3000/api/v1";
const SOCKET_URL = "http://localhost:3000";

const params = new URLSearchParams(window.location.search);
const docId = params.get("id");

if (!docId) {
  window.location.href = "index.html";
}

const socket = io(SOCKET_URL);
const editor = document.getElementById("editor");
const status = document.getElementById("status");
const presence = document.getElementById("presence");
const docTitle = document.getElementById("doc-title");

let isRemoteUpdate = false;

socket.on("connect", () => {
  status.textContent = "Connected";
  status.className = "status connected";

  socket.emit("document:join", docId, (res) => {
    if (res.error) {
      status.textContent = "Document not found";
      return;
    }
    docTitle.textContent = res.document.title;
    editor.value = res.document.content;
    editor.disabled = false;
  });
});

socket.on("disconnect", () => {
  status.textContent = "Disconnected — reconnecting...";
  status.className = "status disconnected";
  editor.disabled = true;
});

socket.on("document:updated", (data) => {
  isRemoteUpdate = true;
  const cursorPos = editor.selectionStart;
  editor.value = data.content;
  editor.setSelectionRange(cursorPos, cursorPos);
  isRemoteUpdate = false;
});

socket.on("presence:updated", (data) => {
  presence.textContent = `👤 ${data.count}`;
});

let debounceTimer;
editor.addEventListener("input", () => {
  if (isRemoteUpdate) return;

  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    socket.emit("document:edit", { docId, content: editor.value }, (res) => {
      if (res?.error) console.error("Edit failed:", res.error);
    });
  }, 300);
});

window.addEventListener("beforeunload", () => {
  socket.emit("document:leave", docId);
});
