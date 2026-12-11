import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../src/lib/prisma";
import { mulberry32 } from "../src/ot/testkit";
import { login, startTestServer, type LoggedIn, type TestServer } from "./helpers";
import { closeSockets, connect, createDocument, joinEditor, readDocument, settle, type Editor } from "./helpers/socket";

const servers: TestServer[] = [];

async function start(): Promise<TestServer> {
  const server = await startTestServer();
  servers.push(server);
  return server;
}

let users: LoggedIn[];
let docId: string;

beforeEach(async () => {
  const server = await start();
  users = await Promise.all(["u1", "u2", "u3"].map((name) => login(server.url, name)));
  docId = await createDocument(server.url, users[0].token);
});

afterEach(async () => {
  closeSockets();
  for (const server of servers.splice(0)) await server.close();
});

async function editors(urls: string[]): Promise<Editor[]> {
  return Promise.all(
    urls.map(async (url, i) => joinEditor(await connect(url, users[i].token), docId)),
  );
}

async function expectConverged(all: Editor[]): Promise<void> {
  const { content, version } = await readDocument(docId);
  for (const editor of all) {
    expect(editor.text).toBe(content);
    expect(editor.version).toBe(version);
  }
  const rows = await prisma.documentOperation.findMany({ where: { documentId: docId }, select: { version: true } });
  expect(rows.map((r) => r.version).sort((a, b) => a - b)).toEqual(Array.from({ length: version }, (_, i) => i + 1));
}

async function hammer(all: Editor[], seed: number, edits: number): Promise<void> {
  await Promise.all(all.map((editor, i) => editor.type(mulberry32(seed * 100 + i), edits, 4)));
  await settle(all, docId);
  await expectConverged(all);
}

describe("convergence on one instance", () => {
  it.each([1, 2, 3])("two clients typing concurrently converge (seed %i)", async (seed) => {
    const server = servers[0];
    await hammer(await editors([server.url, server.url]), seed, 40);
  });

  it.each([4, 5, 6])("three clients typing concurrently converge (seed %i)", async (seed) => {
    const server = servers[0];
    await hammer(await editors([server.url, server.url, server.url]), seed, 40);
  });

  it("keeps converging when edits arrive in one synchronous burst", async () => {
    const server = servers[0];
    const all = await editors([server.url, server.url, server.url]);
    all.forEach((editor, i) => {
      const rng = mulberry32(900 + i);
      for (let n = 0; n < 50; n++) editor.edit(rng);
    });
    await settle(all, docId);
    await expectConverged(all);
  });
});

describe("convergence across two server instances", () => {
  it.each([7, 8])("clients on different instances converge (seed %i)", async (seed) => {
    const second = await start();
    await hammer(await editors([servers[0].url, second.url]), seed, 40);
  });

  it("three clients spread over two instances converge", async () => {
    const second = await start();
    await hammer(await editors([servers[0].url, second.url, servers[0].url]), 9, 40);
  });

  it("delivers presence across instances", async () => {
    const second = await start();
    const a = await connect(servers[0].url, users[0].token);
    const b = await connect(second.url, users[1].token);
    await joinEditor(a, docId);
    const seen = new Promise<string[]>((resolve) =>
      a.on("presence", (p: { users: { username: string }[] }) => {
        if (p.users.length === 2) resolve(p.users.map((u) => u.username).sort());
      }),
    );
    await joinEditor(b, docId);
    expect(await seen).toEqual(["u1", "u2"]);
  });
});
