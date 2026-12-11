import type { AddressInfo } from "net";
import request from "supertest";
import { createServer, type AppServer } from "../../src/createServer";

export interface TestServer extends AppServer {
  url: string;
}

export async function startTestServer(): Promise<TestServer> {
  const server = await createServer();
  await new Promise<void>((resolve) => server.httpServer.listen(0, resolve));
  const { port } = server.httpServer.address() as AddressInfo;
  return { ...server, url: `http://localhost:${port}` };
}

export interface LoggedIn {
  token: string;
  user: { id: string; username: string; color: string };
}

export async function login(url: string, username: string): Promise<LoggedIn> {
  const res = await request(url).post("/api/v1/auth/login").send({ username });
  if (res.status !== 200) throw new Error(`login failed: ${res.status}`);
  return res.body;
}

export function bearer(token: string): { Authorization: string } {
  return { Authorization: `Bearer ${token}` };
}
