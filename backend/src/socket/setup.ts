import { Server } from "socket.io";
import http from "http";
import { registerDocumentHandlers } from "./handlers/documentHandler";

export function setupSocket(server: http.Server): Server {
  const io = new Server(server, {
    cors: { origin: "*" },
  });

  io.on("connection", (socket) => {
    console.log(`[Socket] Client connected: ${socket.id}`);
    registerDocumentHandlers(io, socket);

    socket.on("disconnect", () => {
      console.log(`[Socket] Client disconnected: ${socket.id}`);
    });
  });

  return io;
}
