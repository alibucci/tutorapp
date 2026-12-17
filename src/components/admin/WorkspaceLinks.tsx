import { WORKSPACE_RECORDS, workspaceLinks, type WorkspaceKey } from "@/lib/workspaceLinks";

const WORKSPACE_ICON = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M12 3 3 7.5 12 12l9-4.5z" />
    <path d="m3 12 9 4.5 9-4.5" />
    <path d="m3 16.5 9 4.5 9-4.5" />
  </svg>
);

/** The Notion records behind an Admin screen; "not linked" where none is set. Operators only. */
export function WorkspaceLinks({ keys }: { keys: WorkspaceKey[] }) {
  const links = workspaceLinks();
  return (
    <aside className="card card-pad stack-sm" aria-labelledby="ws-title">
      <h2 id="ws-title" className="t-eyebrow v2-admin-section-title">
        <span className="v2-admin-section-icon">{WORKSPACE_ICON}</span>
        Connected workspace
      </h2>
      <ul className="v2-ws-links">
        {keys.map((key) => (
          <li key={key} className="v2-ws-link">
            {links[key] ? (
              <a href={links[key]} target="_blank" rel="noreferrer noopener" className="underline">
                {WORKSPACE_RECORDS[key]}
              </a>
            ) : (
              <>
                <span className="t-muted">{WORKSPACE_RECORDS[key]}</span>
                <span className="tag tag-quiet">Not linked</span>
              </>
            )}
          </li>
        ))}
      </ul>
    </aside>
  );
}
