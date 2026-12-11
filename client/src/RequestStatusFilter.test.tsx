import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import App from "./App";

const json = (data: unknown) => ({ ok: true, json: async () => data }) as Response;
const account = { id: 1, email: "filter@example.test", role: "REQUESTER" };
const pending = { id: 1, title: "Office desk", description: "Oak", status: "PENDING", createdAt: "2026-11-28" };
const returned = { ...pending, id: 2, title: "Desk chairs", status: "RETURNED" };

it("F06-T04 selects matching history, shows no matches, and clears to all statuses", async () => {
  const reads: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (path, init) => {
    if (path === "/api/auth/me") return json(account);
    if (String(path).startsWith("/api/requests/mine")) {
      expect(init?.credentials).toBe("include");
      expect(init?.method ?? "GET").toBe("GET");
      reads.push(String(path));
      if (path === "/api/requests/mine?status=RETURNED") return json([returned]);
      if (path === "/api/requests/mine?status=APPROVED") return json([]);
      if (path === "/api/requests/mine") return json([returned, pending]);
      throw new Error("Unexpected status query");
    }
    return json({});
  }));
  const user = userEvent.setup();
  render(<App />);
  await screen.findByText("Office desk");
  const select = screen.getByRole("combobox", { name: "Filter by status" });
  expect(select).toHaveValue("");
  await user.selectOptions(select, "RETURNED");
  expect(await screen.findByText("Desk chairs")).toBeVisible();
  expect(screen.queryByText("Office desk")).toBeNull();
  await user.selectOptions(select, "APPROVED");
  expect(await screen.findByText("No requests match this status.")).toBeVisible();
  await user.selectOptions(select, "All statuses");
  expect(await screen.findByText("Office desk")).toBeVisible();
  expect(screen.getByText("Desk chairs")).toBeVisible();
  expect(reads).toEqual([
  "/api/requests/mine",
  "/api/requests/mine/decision-summary",
  "/api/requests/mine?status=RETURNED",
  "/api/requests/mine?status=APPROVED",
  "/api/requests/mine",
]);
});

it("F06-T04 keeps the cleared list when an earlier filtered read arrives late", async () => {
  let finish!: (value: Response) => void;
  const delayed = new Promise<Response>(resolve => { finish = resolve; });
  const api = vi.fn(async (path) => {
    if (path === "/api/auth/me") return json(account);
    if (path === "/api/requests/mine?status=RETURNED") return delayed;
    return path === "/api/requests/mine" ? json([returned, pending]) : json({});
  });
  vi.stubGlobal("fetch", api);
  const user = userEvent.setup();
  render(<App />);
  const select = await screen.findByLabelText("Filter by status");
  await user.selectOptions(select, "RETURNED");
  await waitFor(() => expect(api).toHaveBeenCalledWith("/api/requests/mine?status=RETURNED", { credentials: "include" }));
  await user.selectOptions(select, "All statuses");
  await screen.findByText("Office desk");
  await act(async () => { finish(json([returned])); });
  expect(screen.getByText("Office desk")).toBeVisible();
});
