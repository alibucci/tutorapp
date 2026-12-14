/**
 * How a tutor or a learner looks on screen (FF-003, FF-014, F01-T14): their
 * initials (nothing stored), an illustrated face put together by hand, or a
 * photo. Pure and client-safe; the photo's bytes live in private storage
 * (avatarStore.ts) and are only ever served to who may see them.
 *
 * Nothing here reads a face: no recognition, no photo-to-avatar, no model.
 */

export const SKIN_TONES = ["#f6d7c3", "#eec19f", "#d9a27a", "#b97c54", "#8d5a3b", "#5e3b26"] as const;
export const HAIR_COLOURS = ["#2b211c", "#5a3a22", "#a0642d", "#d8b06a", "#b9442c", "#8a8f99"] as const;
export const BACKGROUNDS = ["#e8eefb", "#fbede8", "#edf5e4", "#f3eafb", "#e6f3f6", "#fdf1e3"] as const;
export const HAIR_STYLES = ["short", "long", "curly", "bun", "spiky", "braids", "covered", "none"] as const;
export type HairStyle = (typeof HAIR_STYLES)[number];

export const HAIR_LABELS: Record<HairStyle, string> = {
  short: "Short",
  long: "Long",
  curly: "Curly",
  bun: "Bun",
  spiky: "Spiky",
  braids: "Braids",
  covered: "Headscarf",
  none: "No hair",
};

export type DrawnLook = {
  kind: "drawn";
  skin: number;
  hair: HairStyle;
  hairColour: number;
  glasses: boolean;
  background: number;
};

export type PhotoLook = {
  kind: "photo";
  /** The stored file's own name (avatarStore.ts), never a path or URL. */
  file: string;
  at: string;
  /**
   * A learner's photo only: who confirmed the guardian's permission, and
   * when (F01-T14). A tutor's own photo has none - it is their own image.
   */
  consent?: { by: string; at: string };
};

export type AvatarLook = DrawnLook | PhotoLook;

/** Ready-made faces to start from: different skin tones, hair and glasses. */
export const PRESET_LOOKS: DrawnLook[] = [
  { kind: "drawn", skin: 0, hair: "short", hairColour: 3, glasses: false, background: 0 },
  { kind: "drawn", skin: 2, hair: "long", hairColour: 0, glasses: false, background: 1 },
  { kind: "drawn", skin: 4, hair: "curly", hairColour: 0, glasses: false, background: 2 },
  { kind: "drawn", skin: 1, hair: "bun", hairColour: 4, glasses: true, background: 3 },
  { kind: "drawn", skin: 5, hair: "braids", hairColour: 0, glasses: false, background: 4 },
  { kind: "drawn", skin: 3, hair: "spiky", hairColour: 1, glasses: false, background: 5 },
  { kind: "drawn", skin: 2, hair: "covered", hairColour: 1, glasses: false, background: 0 },
  { kind: "drawn", skin: 1, hair: "short", hairColour: 5, glasses: true, background: 2 },
];

const index = (v: unknown, max: number): number | null =>
  Number.isInteger(v) && (v as number) >= 0 && (v as number) < max ? (v as number) : null;

/** A drawn look from a request, or null when any part of it is not ours. */
export function cleanDrawnLook(v: unknown): DrawnLook | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  if (o.kind !== "drawn") return null;
  const skin = index(o.skin, SKIN_TONES.length);
  const hairColour = index(o.hairColour, HAIR_COLOURS.length);
  const background = index(o.background, BACKGROUNDS.length);
  const hair = HAIR_STYLES.find((h) => h === o.hair);
  if (skin === null || hairColour === null || background === null || !hair || typeof o.glasses !== "boolean") return null;
  return { kind: "drawn", skin, hair, hairColour, glasses: o.glasses, background };
}

/** The first letter shown when there is no look: the same rule everywhere. */
export function initialOf(name: string | undefined): string {
  return (name ?? "").trim().charAt(0).toUpperCase() || "?";
}

/** What a face needs on screen: a name for initials, and a look or a photo when there is one. */
export type Face = { name: string; look?: DrawnLook; photo?: string };

/**
 * The face of a tutor or learner. `photos` false shows a stored photo as
 * initials (a learner's photo while photos are closed for their tutor).
 * The photo's address is its private route, with its date so a new photo is
 * never served from the cache.
 */
export function faceOf(
  kind: "tutor" | "student",
  who: { id: string; name: string; avatar?: AvatarLook } | null | undefined,
  photos = true,
): Face {
  if (!who) return { name: "" };
  const a = who.avatar;
  if (a?.kind === "drawn") return { name: who.name, look: a };
  if (a?.kind === "photo" && photos) {
    return { name: who.name, photo: `/api/avatar/${kind}/${who.id}?v=${encodeURIComponent(a.at)}` };
  }
  return { name: who.name };
}
