"use client";

import { createContext, useCallback, useContext, useState } from "react";

type Issued = {
  tutorId: string;
  name: string;
  login: string;
  link: string;
  expiresAt: string;
  /** Shown under the usual explanation, for a reissue where an earlier link just stopped working. */
  note?: string;
};

const IssueContext = createContext<(issued: Issued) => void>(() => {});

/** Hand a new sign-in link to the card at the top of the admin pages. */
export function useIssueLink() {
  return useContext(IssueContext);
}

/**
 * The links the server has just made, on every admin page until each one is
 * dismissed.
 *
 * They live here, in the admin layout, because the layout outlasts the pages
 * inside it: kept on the tutors page, a card vanished as soon as the admin
 * opened the tutor they had just created.
 *
 * Tab memory only, on purpose: a live link opens an account and has no
 * business in localStorage. A reload loses it, and "New sign-in link" makes
 * another (which replaces this one).
 */
export function IssuedLinks({ children }: { children: React.ReactNode }) {
  const [issued, setIssued] = useState<Issued[]>([]);

  const issue = useCallback(
    (next: Issued) =>
      // A second link for the same tutor replaces the first, which no longer
      // works. Anyone else's card stays until it has been passed on.
      setIssued((all) => [...all.filter((i) => i.tutorId !== next.tutorId), next]),
    [],
  );

  return (
    <IssueContext.Provider value={issue}>
      {issued.length > 0 && (
        <div className="stack-lg mb-8">
          {issued.map((i) => (
            <LinkCard
              // Keyed by link: a new one starts again from "not copied".
              key={i.link}
              issued={i}
              onDone={() => setIssued((all) => all.filter((other) => other.tutorId !== i.tutorId))}
            />
          ))}
        </div>
      )}
      {children}
    </IssueContext.Provider>
  );
}

function LinkCard({ issued, onDone }: { issued: Issued; onDone: () => void }) {
  const [copied, setCopied] = useState(false);
  const until = new Date(issued.expiresAt).toLocaleString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

  return (
    <div className="card border-accent bg-accent-soft p-5">
      <p className="t-subtitle">Sign-in link for {issued.name}</p>
      <p className="mt-2 break-all font-mono t-small select-all">{issued.link}</p>
      <p className="hint">
        Send it to {issued.name} only. It works once, until {until}: they choose
        their own password and confirm their email. Copy it now - a reload loses
        it, and &ldquo;New sign-in link&rdquo; makes another.
      </p>
      {issued.note && <p className="hint">{issued.note}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          onClick={() =>
            void navigator.clipboard
              .writeText(
                `Your aloudli account is ready. Open this link to choose your password:\n${issued.link}\n\nYour login: ${issued.login}\nThe link works once, until ${until}.`,
              )
              .then(() => setCopied(true))
          }
          className="btn btn-primary"
        >
          {copied ? "Copied" : "Copy message"}
        </button>
        <button onClick={onDone} className="btn btn-quiet">
          Done
        </button>
      </div>
    </div>
  );
}
