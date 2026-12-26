import type { PersonId } from "./script";

type Look = {
  bg: string;
  skin: string;
  skinShade: string;
  hair: string;
  hairShade: string;
  cloth: string;
  clothShade: string;
};

/** Flat paper colors for each person. The lines are the same dark ink as Mo's. */
const LOOKS: Record<PersonId, Look> = {
  priya: {
    bg: "var(--color-lilac)",
    skin: "#c98f66",
    skinShade: "#b27a53",
    hair: "#3a2a22",
    hairShade: "#271b15",
    cloth: "#e9b44c",
    clothShade: "#d19a33",
  },
  kofi: {
    bg: "var(--color-butter)",
    skin: "#8d5a3b",
    skinShade: "#744729",
    hair: "#2b2420",
    hairShade: "#1f1915",
    cloth: "#7fb89a",
    clothShade: "#66a082",
  },
  mei: {
    bg: "var(--color-sky)",
    skin: "#f2cfae",
    skinShade: "#e0b78f",
    hair: "#33364f",
    hairShade: "#262840",
    cloth: "#ef8f7b",
    clothShade: "#d97862",
  },
  sam: {
    bg: "var(--color-mint)",
    skin: "#e6b996",
    skinShade: "#d29f79",
    hair: "#c4622d",
    hairShade: "#a84d1f",
    cloth: "#4fa3a8",
    clothShade: "#3a8a8f",
  },
};

const HEAD = "20,26 24,17 32,14 40,17 44,26 42,36 36,43 28,43 22,36";
const HEAD_SHADE = "36,15 40,17 44,26 42,36 36,43 33,43 35,30";

/** Hair behind the head and in front of it, one pair of polygons per person. */
const HAIR: Record<
  PersonId,
  { back?: string; backShade?: string; front: string; frontShade: string }
> = {
  priya: {
    back: "16,34 17,17 26,8 38,8 47,17 48,34 47,54 39,54 41,38 23,38 25,54 17,54",
    backShade: "38,8 47,17 48,34 47,54 39,54 41,38 40,20",
    front: "21,28 23,16 32,12 42,16 44,28 41,21 33,18 25,22",
    frontShade: "32,12 42,16 44,28 41,21 33,18",
  },
  kofi: {
    front: "20,25 21,13 27,8 38,8 43,13 44,25 41,18 23,18",
    frontShade: "33,8 38,8 43,13 44,25 41,18 34,18",
  },
  mei: {
    back: "16,38 16,19 24,9 40,9 48,19 48,38 43,38 43,24 21,24 21,38",
    backShade: "40,9 48,19 48,38 43,38 43,24 38,20",
    front: "20,26 22,16 32,12 42,16 44,26 32,20",
    frontShade: "32,12 42,16 44,26 36,21",
  },
  sam: {
    front:
      "19,28 16,20 21,12 27,8 33,6 40,8 45,12 48,20 45,28 42,20 32,16 23,20",
    frontShade: "33,6 40,8 45,12 48,20 45,28 42,20 36,17",
  },
};

/** Eyes sit at 27,28 and 37,28. */
function Glasses({ person }: { person: PersonId }) {
  if (person === "kofi") {
    return (
      <g fill="none" strokeWidth="1.4">
        <path d="M22.5 25.5 L31 25.5 L30.5 31 L23.5 31 Z" />
        <path d="M33 25.5 L41.5 25.5 L40.5 31 L33.5 31 Z" />
        <path d="M31 27 L33 27" />
      </g>
    );
  }
  if (person === "sam") {
    return (
      <g fill="none" strokeWidth="1.4">
        <circle cx="27" cy="28" r="4.3" />
        <circle cx="37" cy="28" r="4.3" />
        <path d="M31.3 27.5 L32.7 27.5" />
      </g>
    );
  }
  return null;
}

/**
 * A drawn profile picture in Mo's flat-paper style: one polygon per facet, a shade facet beside each,
 * and a dark line around all of them. Decorative, so the parent names the people.
 */
export function Portrait({ person, size }: { person: PersonId; size: number }) {
  const look = LOOKS[person];
  const hair = HAIR[person];
  return (
    <svg
      className="portrait"
      viewBox="0 0 64 64"
      width={size}
      height={size}
      focusable="false"
      aria-hidden="true"
    >
      <g className="portrait-lines" strokeWidth="1.6">
        <rect width="64" height="64" style={{ fill: look.bg }} stroke="none" />
        {hair.back && <polygon points={hair.back} fill={look.hair} />}
        {hair.backShade && (
          <polygon
            points={hair.backShade}
            fill={look.hairShade}
            stroke="none"
          />
        )}
        <polygon
          points="4,66 10,52 24,46 40,46 54,52 60,66"
          fill={look.cloth}
        />
        <polygon
          points="40,46 54,52 60,66 38,66"
          fill={look.clothShade}
          stroke="none"
        />
        <polygon points="4,66 10,52 24,46 40,46 54,52 60,66" fill="none" />
        <polygon points="26,38 38,38 40,50 32,54 24,50" fill={look.skinShade} />
        <polygon points={HEAD} fill={look.skin} />
        <polygon points={HEAD_SHADE} fill={look.skinShade} stroke="none" />
        <polygon points={HEAD} fill="none" />
        <polygon points={hair.front} fill={look.hair} />
        <polygon points={hair.frontShade} fill={look.hairShade} stroke="none" />
        <polygon points={hair.front} fill="none" />
        <circle
          cx="27"
          cy="28"
          r="1.5"
          className="portrait-ink"
          stroke="none"
        />
        <circle
          cx="37"
          cy="28"
          r="1.5"
          className="portrait-ink"
          stroke="none"
        />
        <path d="M32 29 L30.6 33.4 L33 33.4" fill="none" strokeWidth="1.1" />
        <path d="M29 37.5 L35 37.5" fill="none" />
        <Glasses person={person} />
      </g>
    </svg>
  );
}
