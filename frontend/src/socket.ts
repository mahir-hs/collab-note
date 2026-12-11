import { io } from "socket.io-client";
import { clearSession } from "./auth";

export function createSocket(token: string) {
  const socket = io({ auth: { token } });
  socket.on("connect_error", (err) => {
    if (err.message === "UNAUTHORIZED") clearSession();
  });
  return socket;
}
