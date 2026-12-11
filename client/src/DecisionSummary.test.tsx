
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import DecisionSummary from "./DecisionSummary";

function fakeResponse(data: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => data,
  } as Response;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("F-07 Requester Decision Summary", () => {
  it("F07-UI-01 displays all decision counts", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        fakeResponse({
          approved: 3,
          rejected: 2,
          returned: 4,
          total: 9,
        }),
      ),
    );

    render(<DecisionSummary />);

    expect(await screen.findByText("3")).toBeInTheDocument();
    expect(screen.getByText("2")).toBeInTheDocument();
    expect(screen.getByText("4")).toBeInTheDocument();
    expect(screen.getByText("9")).toBeInTheDocument();
  });

  it("F07-UI-02 displays zero counts", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        fakeResponse({
          approved: 0,
          rejected: 0,
          returned: 0,
          total: 0,
        }),
      ),
    );

    render(<DecisionSummary />);

    await waitFor(() => {
      expect(screen.getAllByText("0")).toHaveLength(4);
    });
  });

  it("F07-UI-03 displays loading feedback", async () => {
    let finishRequest!: (response: Response) => void;

    vi.stubGlobal(
      "fetch",
      vi.fn(
        () =>
          new Promise<Response>((resolve) => {
            finishRequest = resolve;
          }),
      ),
    );

    render(<DecisionSummary />);

    expect(screen.getByRole("status")).toHaveTextContent(
      "Loading decision summary…",
    );

    finishRequest(
      fakeResponse({
        approved: 1,
        rejected: 0,
        returned: 0,
        total: 1,
      }),
    );

    await waitFor(() => {
  expect(screen.getAllByText("1")).toHaveLength(2);
});
  });

  it("F07-UI-04 displays an error and retries successfully", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn()
      .mockRejectedValueOnce(new Error("Network error"))
      .mockResolvedValueOnce(
        fakeResponse({
          approved: 2,
          rejected: 1,
          returned: 1,
          total: 4,
        }),
      );

    vi.stubGlobal("fetch", fetchMock);

    render(<DecisionSummary />);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not load your decision summary. Please try again.",
    );

    await user.click(screen.getByRole("button", { name: "Retry summary" }));

    expect(await screen.findByText("4")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("F07-UI-05 sends the session cookie with the summary request", async () => {
    const fetchMock = vi.fn(async () =>
      fakeResponse({
        approved: 1,
        rejected: 0,
        returned: 0,
        total: 1,
      }),
    );

    vi.stubGlobal("fetch", fetchMock);

    render(<DecisionSummary />);

    await waitFor(() => {
  expect(screen.getAllByText("1")).toHaveLength(2);
});

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/requests/mine/decision-summary",
      { credentials: "include" },
    );
  });
});
