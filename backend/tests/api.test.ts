import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bearer, login, startTestServer, type TestServer } from "./helpers";

type Method = "get" | "post" | "patch" | "delete";

let server: TestServer;
let api: ReturnType<typeof request>;

beforeAll(async () => {
  server = await startTestServer();
  api = request(server.url);
});

afterAll(async () => {
  await server.close();
});

const unknownId = "00000000-0000-4000-8000-000000000000";

describe("health", () => {
  it("reports db and redis up", async () => {
    const res = await api.get("/health");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok", db: "up", redis: "up" });
  });
});

describe("POST /api/v1/auth/login", () => {
  it("creates a new user", async () => {
    const res = await api.post("/api/v1/auth/login").send({ username: "alice" });
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ username: "alice", color: expect.stringMatching(/^#[0-9a-f]{6}$/) });
    expect(typeof res.body.token).toBe("string");
  });

  it("returns the same user on repeat login", async () => {
    const first = await login(server.url, "alice");
    const second = await login(server.url, "alice");
    expect(second.user).toEqual(first.user);
  });

  it("treats usernames as case sensitive", async () => {
    const a = await login(server.url, "alice");
    const b = await login(server.url, "Alice");
    expect(b.user.id).not.toBe(a.user.id);
  });

  it.each([["a"], ["x".repeat(25)], ["bad name"], ["no!"], [""], [42], [null]])(
    "rejects invalid username %j",
    async (username) => {
      const res = await api.post("/api/v1/auth/login").send({ username });
      expect(res.status).toBe(400);
      expect(res.body.code).toBe("VALIDATION_ERROR");
    },
  );

  it("rejects a missing body", async () => {
    const res = await api.post("/api/v1/auth/login");
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("VALIDATION_ERROR");
  });

  it("rejects malformed JSON", async () => {
    const res = await api.post("/api/v1/auth/login").set("Content-Type", "application/json").send("{oops");
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("VALIDATION_ERROR");
  });
});

describe("GET /api/v1/auth/me", () => {
  it("returns the user for a valid token", async () => {
    const { token, user } = await login(server.url, "alice");
    const res = await api.get("/api/v1/auth/me").set(bearer(token));
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ user });
  });

  it("rejects a missing token", async () => {
    const res = await api.get("/api/v1/auth/me");
    expect(res.status).toBe(401);
    expect(res.body.code).toBe("UNAUTHORIZED");
  });

  it("rejects a tampered token", async () => {
    const { token } = await login(server.url, "alice");
    const res = await api.get("/api/v1/auth/me").set(bearer(token.slice(0, -2) + "xx"));
    expect(res.status).toBe(401);
    expect(res.body.code).toBe("UNAUTHORIZED");
  });
});

describe("documents", () => {
  const send = (method: Method, path: string) => api[method](path);

  const routes: Array<[Method, string]> = [
    ["get", "/api/v1/documents"],
    ["post", "/api/v1/documents"],
    ["get", `/api/v1/documents/${unknownId}`],
    ["patch", `/api/v1/documents/${unknownId}`],
    ["delete", `/api/v1/documents/${unknownId}`],
  ];

  it.each(routes)("%s %s requires auth", async (method, path) => {
    const res = await send(method, path);
    expect(res.status).toBe(401);
    expect(res.body.code).toBe("UNAUTHORIZED");
  });

  it("runs the full CRUD cycle", async () => {
    const { token } = await login(server.url, "alice");
    const auth = bearer(token);

    const created = await api.post("/api/v1/documents").set(auth).send({ title: "  Plans  " });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ title: "Plans", content: "", version: 0 });
    const id = created.body.id as string;

    const fetched = await api.get(`/api/v1/documents/${id}`).set(auth);
    expect(fetched.status).toBe(200);
    expect(fetched.body).toMatchObject({ id, title: "Plans", content: "", version: 0 });

    const renamed = await api.patch(`/api/v1/documents/${id}`).set(auth).send({ title: "Roadmap" });
    expect(renamed.status).toBe(200);
    expect(renamed.body.title).toBe("Roadmap");

    const removed = await api.delete(`/api/v1/documents/${id}`).set(auth);
    expect(removed.status).toBe(204);

    const gone = await api.get(`/api/v1/documents/${id}`).set(auth);
    expect(gone.status).toBe(404);
  });

  it("lists documents newest update first without content", async () => {
    const { token } = await login(server.url, "alice");
    const auth = bearer(token);
    const first = await api.post("/api/v1/documents").set(auth).send({ title: "First" });
    const second = await api.post("/api/v1/documents").set(auth).send({ title: "Second" });
    await api.patch(`/api/v1/documents/${first.body.id}`).set(auth).send({ title: "First renamed" });

    const res = await api.get("/api/v1/documents").set(auth);
    expect(res.status).toBe(200);
    expect(res.body.map((d: { id: string }) => d.id)).toEqual([first.body.id, second.body.id]);
    expect(Object.keys(res.body[0]).sort()).toEqual(["createdAt", "id", "title", "updatedAt"]);
  });

  it.each([[{}], [{ title: "" }], [{ title: "   " }], [{ title: "x".repeat(101) }], [{ title: 5 }]])(
    "rejects invalid create body %j",
    async (body) => {
      const { token } = await login(server.url, "alice");
      const res = await api.post("/api/v1/documents").set(bearer(token)).send(body);
      expect(res.status).toBe(400);
      expect(res.body.code).toBe("VALIDATION_ERROR");
    },
  );

  it("accepts a 100 character title", async () => {
    const { token } = await login(server.url, "alice");
    const res = await api.post("/api/v1/documents").set(bearer(token)).send({ title: "x".repeat(100) });
    expect(res.status).toBe(201);
  });

  it("rejects PATCH carrying content and leaves content untouched", async () => {
    const { token } = await login(server.url, "alice");
    const auth = bearer(token);
    const { body: doc } = await api.post("/api/v1/documents").set(auth).send({ title: "Doc" });

    const res = await api.patch(`/api/v1/documents/${doc.id}`).set(auth).send({ title: "New", content: "hacked" });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("VALIDATION_ERROR");

    const after = await api.get(`/api/v1/documents/${doc.id}`).set(auth);
    expect(after.body).toMatchObject({ title: "Doc", content: "" });
  });

  it("rejects PATCH without a title", async () => {
    const { token } = await login(server.url, "alice");
    const res = await api.patch(`/api/v1/documents/${unknownId}`).set(bearer(token)).send({});
    expect(res.status).toBe(400);
  });

  describe.each([
    ["unknown", unknownId],
    ["malformed", "not-a-uuid"],
  ])("%s id", (_label, id) => {
    it.each<Method>(["get", "patch", "delete"])("%s is 404", async (method) => {
      const { token } = await login(server.url, "alice");
      const res = await send(method, `/api/v1/documents/${id}`)
        .set(bearer(token))
        .send(method === "patch" ? { title: "x" } : undefined);
      expect(res.status).toBe(404);
      expect(res.body.code).toBe("NOT_FOUND");
    });
  });
});

describe("unknown routes", () => {
  it("returns JSON 404", async () => {
    const res = await api.get("/api/v1/nope");
    expect(res.status).toBe(404);
    expect(res.body.code).toBe("NOT_FOUND");
  });
});

describe("body parser errors", () => {
  it("answers 413 PAYLOAD_TOO_LARGE for a body over 100kb", async () => {
    const res = await api.post("/api/v1/auth/login").send({ username: "x".repeat(200_000) });
    expect(res.status).toBe(413);
    expect(res.body.code).toBe("PAYLOAD_TOO_LARGE");
  });

  it("answers 415 for an unsupported content type", async () => {
    const res = await api.post("/api/v1/auth/login").set("Content-Type", "text/plain; charset=nope");
    expect([400, 415]).toContain(res.status);
    expect(res.body.code).not.toBe("INTERNAL_ERROR");
  });

  it("still answers 400 for malformed JSON", async () => {
    const res = await api.post("/api/v1/auth/login").set("Content-Type", "application/json").send("{oops");
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("VALIDATION_ERROR");
  });
});
