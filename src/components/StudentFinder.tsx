"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState } from "react";

export type FinderStudent = { id: string; name: string };

/**
 * Find a student: the tutor's own active students, filtered as they type,
 * opened with Enter or a click. ⌘K / Ctrl+K jumps here from anywhere.
 * Nothing leaves the page: the list came with it from the server.
 */
export function StudentFinder({ students }: { students: FinderStudent[] }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    const found = q ? students.filter((s) => s.name.toLowerCase().includes(q)) : students;
    return found.slice(0, 8);
  }, [query, students]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        input.current?.focus();
        setOpen(true);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  function go(student: FinderStudent) {
    setOpen(false);
    setQuery("");
    input.current?.blur();
    router.push(`/student/${student.id}`);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      setActive((i) => Math.min(i + 1, Math.max(matches.length - 1, 0)));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      const student = matches[active];
      if (student) {
        e.preventDefault();
        go(student);
      }
    } else if (e.key === "Escape") {
      setOpen(false);
      input.current?.blur();
    }
  }

  return (
    <div className="v2-find">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-3.5-3.5" />
      </svg>
      <input
        ref={input}
        type="search"
        role="combobox"
        aria-label="Find a student"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={open && matches[active] ? `${listId}-${active}` : undefined}
        placeholder="Find a student…"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        // Long enough for a click on a result to land before the list closes.
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={onKeyDown}
        autoComplete="off"
        spellCheck={false}
      />
      <kbd aria-hidden>⌘K</kbd>
      {open && (
        <ul id={listId} role="listbox" aria-label="Students">
          {matches.length === 0 ? (
            <li className="v2-find-empty" role="presentation">
              {students.length ? "No student by that name." : "No students yet."}
            </li>
          ) : (
            matches.map((student, i) => (
              <li key={student.id} id={`${listId}-${i}`} role="option" aria-selected={i === active}>
                <a
                  href={`/student/${student.id}`}
                  data-active={i === active}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    go(student);
                  }}
                  onMouseEnter={() => setActive(i)}
                >
                  {student.name}
                </a>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}
