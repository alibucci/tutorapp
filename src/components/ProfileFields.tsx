"use client";

import { useState } from "react";
import { ABOUT_MAX, GOALS, LEVELS, PLAIN_FROM_AGE, PROFILE_MAX } from "@/lib/profile";
import type { StudentProfile } from "@/lib/types";

/** The profile as a form holds it: every field a string or a tick. */
export type ProfileDraft = {
  age: string;
  level: string;
  goal: string;
  about: string;
  interests: string;
  nativeLanguage: string;
  background: string;
  tutorNotes: string;
  shortTasks: boolean;
  look: string;
};

export function draftOf(profile: StudentProfile | undefined): ProfileDraft {
  return {
    age: profile?.age ? String(profile.age) : "",
    level: profile?.level ?? "",
    goal: profile?.goal ?? "",
    about: profile?.about ?? "",
    interests: profile?.interests ?? "",
    nativeLanguage: profile?.nativeLanguage ?? "",
    background: profile?.background ?? "",
    tutorNotes: profile?.tutorNotes ?? "",
    shortTasks: Boolean(profile?.shortTasks),
    look: profile?.look ?? "",
  };
}

/**
 * What the server is sent: empty fields left out - except the newer free-text
 * fields, which are always sent, so emptying one clears it. A profile without
 * them keeps what is saved (mergeProfileForm in profile.ts). The parents'
 * requirement is not sent from here: it is saved with the learning programme.
 */
export function profileOf(draft: ProfileDraft) {
  return {
    ...(draft.age.trim() && { age: Number(draft.age) }),
    ...(draft.level && { level: draft.level }),
    ...(draft.goal && { goal: draft.goal }),
    ...(draft.about.trim() && { about: draft.about.trim() }),
    ...(draft.shortTasks && { shortTasks: true }),
    ...(draft.look && { look: draft.look }),
    interests: draft.interests.trim(),
    nativeLanguage: draft.nativeLanguage.trim(),
    background: draft.background.trim(),
    tutorNotes: draft.tutorNotes.trim(),
  };
}

/**
 * Age, level, goal, a line about the learner and their interests; the rest
 * folded away. Shared by add and edit, so adding a student stays a name and
 * whatever the tutor already knows.
 */
export function ProfileFields({
  draft,
  onChange,
}: {
  draft: ProfileDraft;
  onChange: (next: ProfileDraft) => void;
}) {
  const set = (patch: Partial<ProfileDraft>) => onChange({ ...draft, ...patch });
  // Open from the start when something in it is filled in, so it is not missed.
  const [moreOpen] = useState(() => Boolean(draft.nativeLanguage || draft.background || draft.tutorNotes));
  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-3">
        <label className="block">
          <span className="label">Age</span>
          <input
            type="number"
            inputMode="numeric"
            min={3}
            max={99}
            value={draft.age}
            onChange={(e) => set({ age: e.target.value })}
            className="field"
          />
        </label>
        <label className="block">
          <span className="label">English level</span>
          <select value={draft.level} onChange={(e) => set({ level: e.target.value })} className="field">
            <option value="">Not sure</option>
            {LEVELS.map((l) => (
              <option key={l.id} value={l.id}>
                {l.label}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="label">Goal</span>
          <select value={draft.goal} onChange={(e) => set({ goal: e.target.value })} className="field">
            <option value="">School English</option>
            {GOALS.filter((g) => g.id !== "school").map((g) => (
              <option key={g.id} value={g.id}>
                {g.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <label className="block">
        <span className="label">About them</span>
        <textarea
          value={draft.about}
          onChange={(e) => set({ about: e.target.value })}
          maxLength={ABOUT_MAX}
          rows={3}
          placeholder="e.g. A couple, 25, run their own restaurant in Shanghai."
          className="field"
        />
        <span className="hint">
          Who they are and their world - the homework is set there. No health
          details or diagnoses: use the switch below instead.
        </span>
      </label>

      <label className="block">
        <span className="label">Interests</span>
        <input
          value={draft.interests}
          onChange={(e) => set({ interests: e.target.value })}
          maxLength={PROFILE_MAX.interests}
          placeholder="e.g. Football, cooking, drawing dragons"
          className="field"
        />
        <span className="hint">
          Used to make examples and the theme their own - never instead of what
          is being taught.
        </span>
      </label>

      <label className="flex items-start gap-3">
        <input
          type="checkbox"
          checked={draft.shortTasks}
          onChange={(e) => set({ shortTasks: e.target.checked })}
          className="mt-1 h-5 w-5 shrink-0"
        />
        <span>
          <span className="block font-medium">Short tasks</span>
          <span className="hint">Fewer, shorter tasks, and a change of activity more often.</span>
        </span>
      </label>

      <label className="block">
        <span className="label">Look</span>
        <select value={draft.look} onChange={(e) => set({ look: e.target.value })} className="field">
          <option value="">Automatic: a game under {PLAIN_FROM_AGE}, plain from {PLAIN_FROM_AGE}</option>
          <option value="game">A game, with points</option>
          <option value="plain">Plain, no game</option>
        </select>
      </label>

      <details open={moreOpen} className="t-small">
        <summary className="cursor-pointer font-semibold">First language, background and private notes</summary>
        <div className="mt-4 space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="label">First language</span>
              <input
                value={draft.nativeLanguage}
                onChange={(e) => set({ nativeLanguage: e.target.value })}
                maxLength={PROFILE_MAX.nativeLanguage}
                placeholder="e.g. Mandarin"
                className="field"
              />
            </label>
            <label className="block">
              <span className="label">School and English so far</span>
              <input
                value={draft.background}
                onChange={(e) => set({ background: e.target.value })}
                maxLength={PROFILE_MAX.background}
                placeholder="e.g. Year 4, two years of English at school"
                className="field"
              />
            </label>
          </div>
          <label className="block">
            <span className="label">Private notes</span>
            <textarea
              value={draft.tutorNotes}
              onChange={(e) => set({ tutorNotes: e.target.value })}
              maxLength={PROFILE_MAX.tutorNotes}
              rows={3}
              placeholder="e.g. Shy at first - give time before asking them to speak."
              className="field"
            />
            <span className="hint">
              Never shown to the family. The AI that writes lessons and homework
              reads them and is told never to show them. No health details or
              diagnoses.
            </span>
          </label>
        </div>
      </details>
    </div>
  );
}
