import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadSession } from "../auth";
import { DocumentList } from "./DocumentList";
import { Login } from "./Login";
import { TitleField } from "./Editor";
import { parseDocId } from "../App";

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

describe("Login", () => {
  it("rejects invalid usernames without calling the API", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    render(<Login />);

    await userEvent.type(screen.getByLabelText("Username"), "a b");
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));

    expect(screen.getByLabelText("Username").getAttribute("aria-invalid")).toBe("true");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("stores the session on success", async () => {
    const user = { id: "u1", username: "ana_1", color: "#2f7d4f" };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json(200, { token: "tok", user })));
    render(<Login />);

    await userEvent.type(screen.getByLabelText("Username"), "ana_1");
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));

    await waitFor(() => expect(loadSession()).toEqual({ token: "tok", user }));
  });

  it("shows the server error", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json(400, { error: "Username taken", code: "VALIDATION_ERROR" })));
    render(<Login />);

    await userEvent.type(screen.getByLabelText("Username"), "ana");
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));

    expect((await screen.findByRole("alert")).textContent).toBe("Username taken");
  });
});

describe("DocumentList", () => {
  const docs = [
    { id: "a", title: '<img src=x onerror="alert(1)">', createdAt: "2026-01-01T00:00:00Z", updatedAt: new Date().toISOString() },
    { id: "b", title: "Plain", createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z" },
  ];

  it("renders titles as text, never as HTML", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json(200, docs)));
    const { container } = render(<DocumentList />);

    expect(await screen.findByText('<img src=x onerror="alert(1)">')).toBeTruthy();
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByText("Updated just now")).toBeTruthy();
  });

  it("shows an empty state", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json(200, [])));
    render(<DocumentList />);
    expect(await screen.findByText(/No notes yet/)).toBeTruthy();
  });

  it("shows an error state with retry", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(json(500, { error: "Database down", code: "INTERNAL" }))
      .mockResolvedValueOnce(json(200, docs));
    vi.stubGlobal("fetch", fetchMock);
    render(<DocumentList />);

    expect((await screen.findByRole("alert")).textContent).toContain("Database down");
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Plain")).toBeTruthy();
  });

  it("asks for confirmation before deleting", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(json(200, docs))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);
    render(<DocumentList />);

    await userEvent.click(await screen.findByRole("button", { name: "Delete Plain" }));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await userEvent.click(screen.getByRole("button", { name: "Confirm delete" }));

    await waitFor(() => expect(screen.queryByText("Plain")).toBeNull());
    expect(fetchMock.mock.calls[1]![1]).toMatchObject({ method: "DELETE" });
  });
});

describe("parseDocId", () => {
  it("decodes valid ids and returns undefined for malformed escapes or other routes", () => {
    expect(parseDocId("#/doc/a%20b")).toBe("a b");
    expect(parseDocId("#/doc/%E0%A4%A")).toBeUndefined();
    expect(parseDocId("#/")).toBeUndefined();
  });
});

describe("TitleField", () => {
  it("does not overwrite what the user is typing when the server title changes", async () => {
    const { rerender } = render(<TitleField docId="d1" serverTitle="Old" />);
    const input = screen.getByLabelText<HTMLInputElement>("Note title");
    await userEvent.click(input);
    await userEvent.type(input, "er");
    rerender(<TitleField docId="d1" serverTitle="Server" />);
    expect(input.value).toBe("Older");
  });

  it("follows the server title when not being edited", () => {
    const { rerender } = render(<TitleField docId="d1" serverTitle="Old" />);
    rerender(<TitleField docId="d1" serverTitle="Server" />);
    expect(screen.getByLabelText<HTMLInputElement>("Note title").value).toBe("Server");
  });
});
