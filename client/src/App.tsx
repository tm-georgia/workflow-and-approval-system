import { useEffect, useRef, useState, type FormEvent } from "react";
import "./App.css";
import ReturnedRequestForm from "./ReturnedRequestForm";
import ReviewerWorkspace from "./ReviewerWorkspace";
import ReleaseBadge from "./ReleaseBadge";
import DecisionSummary from "./DecisionSummary";

type User = {
  id: number;
  email: string;
  role: "REQUESTER" | "REVIEWER";
};

export type RequestItem = {
  id: number;
  title: string;
  description: string;
  status: "PENDING" | "APPROVED" | "REJECTED" | "RETURNED";
  createdAt: string;
  reviewerId?: number | null;
  decidedAt?: string | null;
  history?: { id: number; action: "APPROVED" | "REJECTED" | "RETURNED" | "RESUBMITTED"; reason: string | null }[];
};

async function responseError(response: Response): Promise<string> {
  const data = await response.json().catch(() => ({}));
  return data.error ?? "Something went wrong.";
}

function AppWorkspace() {
  const [user, setUser] = useState<User | null>(null);
  const [requests, setRequests] = useState<RequestItem[]>([]);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [historyError, setHistoryError] = useState("");
  const [historyLoading, setHistoryLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState("");
  const historyQuery = useRef({ status: "", revision: 0 });

  async function loadRequests(failureMessage?: string) {
    const revision = ++historyQuery.current.revision;
    const { status } = historyQuery.current;
    const url = status ? `/api/requests/mine?status=${encodeURIComponent(status)}` : "/api/requests/mine";
    setHistoryLoading(true);
    try {
      const response = await fetch(url, { credentials: "include" });
      if (!response.ok) throw new Error(await responseError(response));
      const items: RequestItem[] = await response.json();
      if (revision === historyQuery.current.revision) {
        setRequests(items);
        setHistoryError("");
      }
    } catch (caught) {
      if (revision === historyQuery.current.revision) {
        if (!failureMessage) throw caught;
        setHistoryError(failureMessage);
      }
    } finally {
      if (revision === historyQuery.current.revision) setHistoryLoading(false);
    }
  }

  function changeStatusFilter(status: string) {
    historyQuery.current.status = status;
    setStatusFilter(status);
    setRequests([]);
    setHistoryError("");
    void loadRequests("Could not load request history. Please try again.");
  }
  useEffect(() => {
    async function loadCurrentUser() {
      try {
        const response = await fetch("/api/auth/me", {
          credentials: "include",
        });

        if (response.ok) {
          const currentUser: User = await response.json();
          setUser(currentUser);

          if (currentUser.role === "REQUESTER") {
            await loadRequests();
          }
        }
      } catch {
        setError("Could not connect to the app. Check that both servers are running.");
      } finally {
        setLoading(false);
      }
    }

    void loadCurrentUser();
  }, []);

  async function handleLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setSuccess("");

    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ email, password }),
      });

      if (!response.ok) {
        throw new Error(await responseError(response));
      }

      const signedInUser: User = await response.json();
      setUser(signedInUser);

      if (signedInUser.role === "REQUESTER") {
        await loadRequests();
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not sign in.");
    }
  }

  async function handleLogout() {
    await fetch("/api/auth/logout", {
      method: "POST",
      credentials: "include",
    });

    historyQuery.current.revision++;
    historyQuery.current.status = "";
    setStatusFilter("");
    setHistoryError("");
    setHistoryLoading(false);
    setUser(null);
    setRequests([]);
    setTitle("");
    setDescription("");
    setPassword("");
    setError("");
    setSuccess("");
  }

  async function handleSubmitRequest(event: FormEvent<HTMLFormElement>) {
  event.preventDefault();
  setError("");
  setSuccess("");
  setHistoryError("");

  try {
    const response = await fetch("/api/requests", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ title, description }),
    });

    if (!response.ok) {
      throw new Error(await responseError(response));
    }

    setTitle("");
    setDescription("");
    setSuccess("Request saved as Pending.");

    await loadRequests("Request saved, but your request history could not be refreshed. Please try again.");
  } catch (caught) {
    setError(caught instanceof Error ? caught.message : "Could not submit request.");
  }
}

  if (loading) {
    return <main className="page"><p>Loading…</p></main>;
  }

  if (!user) {
    return (
      <main className="page">
        <section className="card">
          <p className="eyebrow">WORKFLOW AND APPROVAL SYSTEM</p>
          <h1>Sign in</h1>
          <p className="muted">Sign in to submit or review a request.</p>

          {error && <p className="error">{error}</p>}

          <form onSubmit={handleLogin} className="form">
            <label>
              Email
              <input
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                required
              />
            </label>

            <label>
  Password
  <div className="password-field">
    <input
      type={showPassword ? "text" : "password"}
      value={password}
      onChange={(event) => setPassword(event.target.value)}
      required
    />
    <button
      type="button"
      className="secondary"
      onClick={() => setShowPassword((visible) => !visible)}
      aria-pressed={showPassword}
    >
      {showPassword ? "Hide" : "Show"}
    </button>
  </div>
</label>

            <button type="submit">Sign in</button>
          </form>
        </section>
      </main>
    );
  }

  return (
    <main className="page">
      <header className="topbar">
        <div>
          <p className="eyebrow">WORKFLOW AND APPROVAL SYSTEM</p>
          <h1>{user.role === "REQUESTER" ? "My requests" : "Reviewer workspace"}</h1>
        </div>
        <div className="account">
          <span>{user.email} · {user.role}</span>
          <button className="secondary" onClick={handleLogout}>Sign out</button>
        </div>
      </header>

      {error && <p className="error">{error}</p>}
      {success && <p className="success" role="status">{success}</p>}

      {user.role === "REQUESTER" ? (
  <>
    <DecisionSummary />
    <div className="columns">
          <section className="card">
            <h2>Submit a request</h2>
            <p className="muted">Your request will be saved as Pending.</p>

            <form onSubmit={handleSubmitRequest} className="form">
              <label>
                Title
                <input
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  required
                  maxLength={120}
                />
              </label>

              <label>
                Description
                <textarea
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  required
                  rows={5}
                />
              </label>

              <button type="submit">Submit request</button>
            </form>
          </section>

          <section className="card">
            <h2>Request history</h2>
            <label>
              Filter by status
              <select value={statusFilter} onChange={event => changeStatusFilter(event.target.value)}>
                <option value="">All statuses</option>
                <option value="PENDING">Pending</option>
                <option value="APPROVED">Approved</option>
                <option value="REJECTED">Rejected</option>
                <option value="RETURNED">Returned</option>
              </select>
            </label>

  {historyError && (
    <div>
      <p className="error" role="alert">{historyError}</p>
      <button
        type="button"
        onClick={() => void loadRequests(historyError)}
        disabled={historyLoading}
      >
        {historyLoading ? "Refreshing..." : "Retry history"}
      </button>
    </div>
  )}
            {requests.length === 0 ? (
              !historyError && <p className="muted">{historyLoading ? "Loading request history…" : statusFilter ? "No requests match this status." : "You haven’t submitted any requests yet."}</p>
            ) : (
              <ul className="request-list">
                {requests.map((item) => (
                  <li key={item.id}>
                    <div className="request-heading">
                      <strong className="request-title">{item.title}</strong>
                      <span className={`status ${item.status.toLowerCase()}`}>
                        {item.status}
                      </span>
                    </div>
                    <p>{item.description}</p>
                    <small>{new Date(item.createdAt).toLocaleString()}</small>
                    {item.history?.map((event) => (
                      <p key={event.id} className="request-description">
                        <strong>{event.action === "APPROVED" ? "Approval reason" : event.action === "REJECTED" ? "Rejection reason" : event.action === "RETURNED" ? "Returned for changes" : "Resubmitted"}</strong> {event.reason}
                      </p>
                    ))}
                    {item.status === "RETURNED" && (
                      <ReturnedRequestForm request={item} onSaved={(saved) => {
                        setRequests((items) => items.map((row) => row.id === saved.id ? saved : row)
                          .filter(row => !historyQuery.current.status || row.status === historyQuery.current.status));
                      }} />
                    )}
                    {item.decidedAt && item.reviewerId != null && (
                      <p><small>Decision by Reviewer #{item.reviewerId} on {new Date(item.decidedAt).toLocaleString()}</small></p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
           </div>
  </>
) : (
  <ReviewerWorkspace key={user.id} />
)}
    </main>
  );
}

export default function App() {
  return <><AppWorkspace /><ReleaseBadge /></>;
}
