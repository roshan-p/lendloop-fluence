"use client";
import { useState, type FormEvent } from "react";
import { SignInButton, UserButton } from "@clerk/nextjs";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import { api } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import { categories, conditions } from "../lib/rules";
export default function Home() {
  const { isAuthenticated, isLoading } = useConvexAuth();
  return (
    <main>
      <header>
        <a className="brand" href="/">
          ↗ LendLoop<span>THE NEIGHBORHOOD TOOL SHED</span>
        </a>
        <div>
          {isAuthenticated ? (
            <UserButton />
          ) : (
            <SignInButton mode="modal">
              <button>Sign in to lend or borrow</button>
            </SignInButton>
          )}
        </div>
      </header>
      <section className="hero">
        <p className="eyebrow">LESS BUYING. MORE NEIGHBORING.</p>
        <h1>
          A little help.
          <br />
          <em>A lot closer.</em>
        </h1>
        <p>Borrow what you need. Lend what you don’t.</p>
      </section>
      {isLoading ? (
        <p role="status">Connecting…</p>
      ) : isAuthenticated ? (
        <Board />
      ) : (
        <PublicCatalog />
      )}
      <footer>
        Made for sharing. Personal contact details never appear in the public
        catalog.
      </footer>
    </main>
  );
}
function PublicCatalog() {
  const tools = useQuery(api.tools.catalog, {});
  return (
    <section className="panel">
      <div className="section-title">
        <h2>On the neighborhood shelf</h2>
        <span>{tools?.length ?? "…"} tools</span>
      </div>
      <p>Sign in to see conditions, availability and borrowing options.</p>
      <div className="grid">
        {tools?.map((t, i) => (
          <article className="tool" key={i}>
            <span className="tag">{t.category}</span>
            <h3>{t.name}</h3>
          </article>
        ))}
      </div>
      {tools?.length === 0 && (
        <p className="empty">
          The shelf is ready for its first tool. Be the first to lend something.
        </p>
      )}
    </section>
  );
}
const blank = {
  name: "",
  category: "Other",
  condition: "Good",
  description: "",
};
function Board() {
  const tools = useQuery(api.tools.list, {
      today: new Date().toISOString().slice(0, 10),
    }),
    account = useQuery(api.tools.account, {});
  const [view, setView] = useState<
    "browse" | "listings" | "mine" | "incoming" | "all"
  >("browse");
  const loans = useQuery(
    api.loans.list,
    view === "mine" || view === "incoming" || view === "all"
      ? { view }
      : "skip",
  );
  const create = useMutation(api.tools.create),
    edit = useMutation(api.tools.edit),
    remove = useMutation(api.tools.remove),
    trust = useMutation(api.tools.markTrusted),
    request = useMutation(api.loans.request),
    change = useMutation(api.loans.change);
  const [filter, setFilter] = useState("All"),
    [draft, setDraft] = useState(blank),
    [editId, setEditId] = useState<Id<"tools"> | null>(null),
    [showForm, setShowForm] = useState(false),
    [borrowId, setBorrowId] = useState<Id<"tools"> | null>(null),
    [from, setFrom] = useState(""),
    [to, setTo] = useState(""),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false);
  async function act(fn: () => Promise<unknown>, success: string) {
    setBusy(true);
    setMessage("");
    try {
      await fn();
      setMessage(success);
      return true;
    } catch (e) {
      setMessage(
        e instanceof Error
          ? e.message
          : "The request failed. Please try again.",
      );
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function save(e: FormEvent) {
    e.preventDefault();
    if (
      await act(
        () => (editId ? edit({ id: editId, ...draft }) : create(draft)),
        "Listing saved.",
      )
    ) {
      setShowForm(false);
      setEditId(null);
      setDraft(blank);
    }
  }
  return (
    <>
      <nav className="tabs" aria-label="Tool shed views">
        {(
          [
            "browse",
            "listings",
            "mine",
            "incoming",
            ...(account?.isAdmin ? ["all"] : []),
          ] as const
        ).map((tab) => (
          <button
            className={view === tab ? "active" : ""}
            key={tab}
            onClick={() => setView(tab as typeof view)}
          >
            {
              (
                {
                  browse: "All tools",
                  listings: "My listings",
                  mine: "My requests",
                  incoming: "Incoming requests",
                  all: "Admin · All loans",
                } as Record<string, string>
              )[tab]
            }
          </button>
        ))}
      </nav>
      {message && (
        <p role="status" className="notice">
          {message}
        </p>
      )}
      {view === "browse" || view === "listings" ? (
        <section className="panel">
          <div className="section-title">
            <h2>
              {view === "listings"
                ? "Your corner of the shelf"
                : "Find your next small project"}
            </h2>
            <button
              onClick={() => {
                setDraft(blank);
                setEditId(null);
                setShowForm(true);
              }}
            >
              + List a tool
            </button>
          </div>
          <label className="filter">
            Category
            <select value={filter} onChange={(e) => setFilter(e.target.value)}>
              {["All", ...categories].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
          <div className="grid">
            {tools
              ?.filter(
                (t) =>
                  (view !== "listings" || t.mine) &&
                  (filter === "All" || filter === t.category),
              )
              .map((t) => (
                <article className="tool" key={t.id}>
                  <div className="section-title">
                    <span className="tag">{t.category}</span>
                    <span className={t.available ? "available" : "muted"}>
                      {t.available ? "● Available" : "● Has bookings"}
                    </span>
                  </div>
                  <h3>{t.name}</h3>
                  <p>{t.description}</p>
                  <p className="muted">
                    {t.condition}
                    {t.trusted ? " · ✓ Trusted lender" : ""}
                  </p>
                  <div className="actions">
                    {!t.mine && (
                      <button
                        disabled={busy}
                        onClick={() => {
                          setBorrowId(t.id);
                          setFrom("");
                          setTo("");
                        }}
                      >
                        Request dates
                      </button>
                    )}
                    {t.mine && (
                      <button
                        onClick={() => {
                          setDraft({
                            name: t.name,
                            category: t.category,
                            condition: t.condition,
                            description: t.description,
                          });
                          setEditId(t.id);
                          setShowForm(true);
                        }}
                      >
                        Edit
                      </button>
                    )}
                    {t.canRemove && (
                      <button
                        className="quiet"
                        disabled={busy}
                        onClick={() => {
                          if (
                            confirm(
                              "Remove this listing from the shelf? Existing loans remain visible.",
                            )
                          )
                            void act(
                              () => remove({ id: t.id }),
                              "Listing removed.",
                            );
                        }}
                      >
                        Remove
                      </button>
                    )}
                    {account?.isAdmin && (
                      <button
                        className="quiet"
                        disabled={busy}
                        onClick={() =>
                          void act(
                            () => trust({ toolId: t.id, trusted: !t.trusted }),
                            "Lender status updated.",
                          )
                        }
                      >
                        {t.trusted ? "Remove trust" : "Mark trusted"}
                      </button>
                    )}
                  </div>
                </article>
              ))}
          </div>
          {tools?.filter((t) => view !== "listings" || t.mine).length === 0 && (
            <p className="empty">
              Nothing here yet. Add a tool to get the loop started.
            </p>
          )}
        </section>
      ) : (
        <section className="panel">
          <h2>
            {view === "mine"
              ? "Your borrowing requests"
              : view === "all"
                ? "All loans"
                : "Requests from neighbors"}
          </h2>
          {loans === undefined ? (
            <p>Loading requests…</p>
          ) : loans.length === 0 ? (
            <p className="empty">No requests yet.</p>
          ) : (
            loans.map((l) => (
              <article className="loan" key={l.id}>
                <div className="section-title">
                  <h3>{l.tool}</h3>
                  <span className="tag">{l.status}</span>
                </div>
                <p>
                  {l.from} → {l.to}
                </p>
                <div className="actions">
                  {l.canDecide && (
                    <>
                      <button
                        disabled={busy}
                        onClick={() =>
                          void act(
                            () => change({ id: l.id, status: "approved" }),
                            "Request approved.",
                          )
                        }
                      >
                        Approve
                      </button>
                      <button
                        className="quiet"
                        disabled={busy}
                        onClick={() =>
                          void act(
                            () => change({ id: l.id, status: "declined" }),
                            "Request declined.",
                          )
                        }
                      >
                        Decline
                      </button>
                    </>
                  )}
                  {l.canReturn && (
                    <button
                      disabled={busy}
                      onClick={() =>
                        void act(
                          () => change({ id: l.id, status: "returned" }),
                          "Return recorded. Thank you!",
                        )
                      }
                    >
                      Mark returned
                    </button>
                  )}
                </div>
                <ul className="activity">
                  {l.activity.map((a, i) => (
                    <li key={i}>
                      {a.kind} · {new Date(a.at).toLocaleString()}
                    </li>
                  ))}
                </ul>
                {l.automation.some((a) => a.error) && (
                  <p className="warning">
                    Automation delivery needs attention. Failed requests retry
                    up to five times; contact the administrator if this
                    persists.
                  </p>
                )}
              </article>
            ))
          )}
        </section>
      )}
      {showForm && (
        <dialog open aria-labelledby="listing-title">
          <form onSubmit={save}>
            <h2 id="listing-title">
              {editId ? "Edit your listing" : "Put a tool in the loop"}
            </h2>
            <label>
              Name
              <input
                required
                maxLength={80}
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              />
            </label>
            <label>
              Category
              <select
                value={draft.category}
                onChange={(e) =>
                  setDraft({ ...draft, category: e.target.value })
                }
              >
                {categories.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
            <label>
              Condition
              <select
                value={draft.condition}
                onChange={(e) =>
                  setDraft({ ...draft, condition: e.target.value })
                }
              >
                {conditions.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
            <label>
              Description
              <textarea
                required
                maxLength={500}
                value={draft.description}
                onChange={(e) =>
                  setDraft({ ...draft, description: e.target.value })
                }
              />
            </label>
            <div className="actions">
              <button disabled={busy} type="submit">
                {busy ? "Saving…" : "Save listing"}
              </button>
              <button
                className="quiet"
                type="button"
                onClick={() => setShowForm(false)}
              >
                Cancel
              </button>
            </div>
          </form>
        </dialog>
      )}
      {borrowId && (
        <dialog open aria-labelledby="request-title">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (
                await act(
                  () => request({ toolId: borrowId, from, to }),
                  "Request sent to the lender.",
                )
              )
                setBorrowId(null);
            }}
          >
            <h2 id="request-title">When do you need it?</h2>
            <p>
              The lender approves your request. Dates are reserved only after
              approval.
            </p>
            <label>
              From
              <input
                type="date"
                required
                min={new Date().toISOString().slice(0, 10)}
                value={from}
                onChange={(e) => setFrom(e.target.value)}
              />
            </label>
            <label>
              Through
              <input
                type="date"
                required
                min={from || new Date().toISOString().slice(0, 10)}
                value={to}
                onChange={(e) => setTo(e.target.value)}
              />
            </label>
            <div className="actions">
              <button type="submit" disabled={busy}>
                {busy ? "Sending…" : "Send request"}
              </button>
              <button
                className="quiet"
                type="button"
                onClick={() => setBorrowId(null)}
              >
                Cancel
              </button>
            </div>
          </form>
        </dialog>
      )}
    </>
  );
}
