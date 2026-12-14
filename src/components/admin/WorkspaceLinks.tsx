import { WORKSPACE_RECORDS, workspaceLinks, type WorkspaceKey } from "@/lib/workspaceLinks";

/** The Notion records behind an Admin screen; "not linked" where none is set. Operators only. */
export function WorkspaceLinks({ keys }: { keys: WorkspaceKey[] }) {
  const links = workspaceLinks();
  return (
    <aside className="card card-pad stack-sm" aria-labelledby="ws-title">
      <h2 id="ws-title" className="t-eyebrow">
        In the workspace
      </h2>
      <ul className="v2-ws-links">
        {keys.map((key) => (
          <li key={key}>
            {links[key] ? (
              <a href={links[key]} target="_blank" rel="noreferrer noopener" className="underline">
                {WORKSPACE_RECORDS[key]}
              </a>
            ) : (
              <span className="t-muted">
                {WORKSPACE_RECORDS[key]} <span className="t-caption">· not linked</span>
              </span>
            )}
          </li>
        ))}
      </ul>
    </aside>
  );
}
