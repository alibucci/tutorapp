import { BACKGROUNDS, HAIR_COLOURS, SKIN_TONES, type DrawnLook } from "@/lib/avatarLook";

/**
 * An illustrated face, drawn from a handful of choices (F01-T14): skin tone,
 * hair, hair colour, glasses and background. Plain SVG, server-safe, the
 * same on every screen. Decorative: the name next to it says who it is.
 */
export function AvatarFace({ look }: { look: DrawnLook }) {
  const skin = SKIN_TONES[look.skin] ?? SKIN_TONES[0];
  const hair = HAIR_COLOURS[look.hairColour] ?? HAIR_COLOURS[0];
  const bg = BACKGROUNDS[look.background] ?? BACKGROUNDS[0];
  const curls = [
    [20, 24],
    [23, 18],
    [28, 15],
    [34, 14.5],
    [40, 16.5],
    [44, 21],
    [45, 27],
    [19, 30],
  ];
  return (
    <svg viewBox="0 0 64 64" width="100%" height="100%" aria-hidden focusable="false" className="block">
      <rect width="64" height="64" fill={bg} />
      {/* Behind the head */}
      {look.hair === "long" && <path d="M17 30 C17 11 47 11 47 30 L49 54 L15 54 Z" fill={hair} />}
      {look.hair === "braids" && (
        <>
          <ellipse cx="17.5" cy="42" rx="4" ry="11" fill={hair} />
          <ellipse cx="46.5" cy="42" rx="4" ry="11" fill={hair} />
        </>
      )}
      {look.hair === "covered" && <path d="M13 36 C13 7 51 7 51 36 L54 60 L10 60 Z" fill={hair} />}
      {/* Shoulders and neck */}
      <path d="M12 64 C13 51 22 47 32 47 C42 47 51 51 52 64 Z" fill="#6f61d8" />
      <rect x="28" y="40" width="8" height="9" rx="3" fill={skin} />
      {/* Face */}
      <ellipse cx="32" cy="30" rx="13" ry="15" fill={skin} />
      <circle cx="27" cy="30" r="1.7" fill="#2b211c" />
      <circle cx="37" cy="30" r="1.7" fill="#2b211c" />
      <path d="M27.5 37 Q32 41 36.5 37" stroke="#7a3b2a" strokeWidth="1.6" fill="none" strokeLinecap="round" />
      <circle cx="24" cy="35" r="2.2" fill="#f19a9a" opacity="0.35" />
      <circle cx="40" cy="35" r="2.2" fill="#f19a9a" opacity="0.35" />
      {/* In front */}
      {(look.hair === "short" || look.hair === "long" || look.hair === "bun") && (
        <path d="M18.5 29 C18 13 46 13 45.5 29 C43 22 37 19.5 32 19.5 C27 19.5 21 22 18.5 29 Z" fill={hair} />
      )}
      {look.hair === "bun" && <circle cx="32" cy="11" r="6" fill={hair} />}
      {look.hair === "braids" && <path d="M18.5 30 C18 13 46 13 45.5 30 C42 22 34 19 32 21 C30 19 22 22 18.5 30 Z" fill={hair} />}
      {look.hair === "curly" && curls.map(([x, y], i) => <circle key={i} cx={x} cy={y} r="5.2" fill={hair} />)}
      {look.hair === "spiky" && <path d="M18.5 28 L19 17 L24 20 L26 12 L30 18 L33 10 L36 18 L40 12 L41 20 L46 17 L45.5 28 C42 22 37 20 32 20 C27 20 22 22 18.5 28 Z" fill={hair} />}
      {look.hair === "covered" && <path d="M18 27 C19 16 45 16 46 27 C42 21 37 19.5 32 19.5 C27 19.5 22 21 18 27 Z" fill={hair} opacity="0.85" />}
      {look.glasses && (
        <g stroke="#2b2b33" strokeWidth="1.4" fill="none">
          <circle cx="27" cy="30" r="4.4" />
          <circle cx="37" cy="30" r="4.4" />
          <path d="M31.4 30 L32.6 30" />
        </g>
      )}
    </svg>
  );
}
