
import { useCallback, useEffect, useState } from "react";

type DecisionSummaryData = {
  approved: number;
  rejected: number;
  returned: number;
  total: number;
};

async function responseError(response: Response): Promise<string> {
  const data = await response.json().catch(() => ({}));
  return data.error ?? "Something went wrong.";
}

export default function DecisionSummary() {
  const [summary, setSummary] = useState<DecisionSummaryData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadSummary = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const response = await fetch(
        "/api/requests/mine/decision-summary",
        { credentials: "include" },
      );

      if (!response.ok) {
        throw new Error(await responseError(response));
      }

      const data: DecisionSummaryData = await response.json();
      setSummary(data);
    } catch {
      setError("Could not load your decision summary. Please try again.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  return (
    <section className="card decision-summary" aria-labelledby="decision-summary-title">
      <h2 id="decision-summary-title">Decision summary</h2>
      <p className="muted">
        Overview of decisions made on your requests.
      </p>

      {loading && (
        <p role="status">Loading decision summary…</p>
      )}

      {error && (
        <div>
          <p className="error" role="alert">{error}</p>
          <button
            type="button"
            onClick={() => void loadSummary()}
            disabled={loading}
          >
            {loading ? "Refreshing..." : "Retry summary"}
          </button>
        </div>
      )}

      {!loading && !error && summary && (
        <div className="summary-grid">
          <div className="summary-item">
            <span>Approved</span>
            <strong>{summary.approved}</strong>
          </div>

          <div className="summary-item">
            <span>Rejected</span>
            <strong>{summary.rejected}</strong>
          </div>

          <div className="summary-item">
            <span>Returned</span>
            <strong>{summary.returned}</strong>
          </div>

          <div className="summary-item summary-total">
            <span>Total decisions</span>
            <strong>{summary.total}</strong>
          </div>
        </div>
      )}
    </section>
  );
}
