import { skillKey } from "./memory";
import { DOMAINS, type Domain, type Skill, type SkillArea } from "./types";

/**
 * The core English taxonomy (F02 LE-03): seven fixed domains and a small seed
 * list of concepts with stable ids and the other names they go by, so "past
 * simple" and "simple past" are one thing in every child's record.
 *
 * Controlled on purpose. The model still names new skills freely - most
 * skills are not on this list - but it files them under one of the seven
 * domains, never a new one, and only a person adds a concept here. Matching
 * is on the whole name (skillKey), never on part of it, so a concept and its
 * parts stay apart: "irregular past verbs" is not "past simple".
 */

export type Concept = {
  /** Stable: never renamed, so evidence filed under it keeps its meaning. */
  id: string;
  domain: Domain;
  /** The name shown, and the one the model is asked to use. */
  name: string;
  /** Other names for exactly the same thing. */
  terms: string[];
  /** The broader concept this is part of. */
  parent?: string;
  /** Related, but a different thing: never merged with this one. */
  related?: string[];
};

/** A seed, not a curriculum: grown by people as real skills show the need. */
export const CONCEPTS: Concept[] = [
  { id: "grammar.past-simple", domain: "grammar", name: "Past simple", terms: ["simple past", "past simple tense", "simple past tense"] },
  {
    id: "grammar.past-simple.irregular",
    domain: "grammar",
    name: "Irregular past verbs",
    terms: ["irregular verbs", "irregular past tense verbs", "irregular past tense", "irregular past forms", "past tense irregular verbs"],
    parent: "grammar.past-simple",
  },
  {
    id: "grammar.past-simple.regular",
    domain: "grammar",
    name: "Regular past verbs",
    terms: ["regular past tense verbs", "regular past tense", "ed endings", "past tense ed"],
    parent: "grammar.past-simple",
  },
  { id: "grammar.present-simple", domain: "grammar", name: "Present simple", terms: ["simple present", "present simple tense", "simple present tense"] },
  {
    id: "grammar.present-simple.third-person",
    domain: "grammar",
    name: "Third person -s",
    terms: ["third person s", "3rd person s", "he she it s"],
    parent: "grammar.present-simple",
  },
  { id: "grammar.present-continuous", domain: "grammar", name: "Present continuous", terms: ["present progressive", "present continuous tense"] },
  { id: "grammar.going-to", domain: "grammar", name: "Going to future", terms: ["going to", "be going to", "future with going to"] },
  {
    id: "grammar.questions",
    domain: "grammar",
    name: "Question formation",
    terms: ["forming questions", "making questions", "word order in questions", "question word order"],
    related: ["speaking.storytelling"],
  },
  { id: "grammar.plurals", domain: "grammar", name: "Plural nouns", terms: ["plurals", "plural forms"] },
  { id: "grammar.articles", domain: "grammar", name: "Articles", terms: ["definite and indefinite articles"] },
  { id: "grammar.comparatives", domain: "grammar", name: "Comparatives", terms: ["comparative adjectives", "comparing adjectives"] },
  { id: "grammar.prepositions-place", domain: "grammar", name: "Prepositions of place", terms: ["place prepositions", "in on under"] },
  { id: "vocabulary.travel", domain: "vocabulary", name: "Travel vocabulary", terms: ["travel words"] },
  { id: "vocabulary.animals", domain: "vocabulary", name: "Animal words", terms: ["animals vocabulary", "naming animals", "animal names"] },
  {
    id: "speaking.storytelling",
    domain: "speaking",
    name: "Storytelling",
    terms: ["telling a story", "telling stories", "retelling a story", "retelling stories"],
    related: ["grammar.past-simple"],
  },
  { id: "listening.detail", domain: "listening", name: "Listening for detail", terms: ["listening for details", "listening for specific information"] },
  { id: "reading.comprehension", domain: "reading", name: "Reading comprehension", terms: ["understanding a text", "reading for meaning"] },
  { id: "writing.sentences", domain: "writing", name: "Writing sentences", terms: ["sentence writing", "writing simple sentences"] },
  { id: "pronunciation.word-stress", domain: "pronunciation", name: "Word stress", terms: ["stress in words", "stressing the right syllable"] },
  { id: "pronunciation.th", domain: "pronunciation", name: "The th sound", terms: ["th sound", "th sounds", "pronouncing th"] },
];

let byKey: Map<string, Concept> | null = null;

/** Built on first use: skillKey lives in memory.ts, which imports this file. */
function index(): Map<string, Concept> {
  if (byKey) return byKey;
  byKey = new Map();
  for (const c of CONCEPTS) {
    for (const name of [c.name, ...c.terms]) {
      const key = skillKey(name);
      if (key && !byKey.has(key)) byKey.set(key, c);
    }
  }
  return byKey;
}

/** The concept a name or concept id is, if it is one on the list. */
export function conceptOf(ref: string): Concept | undefined {
  if (!ref) return undefined;
  return CONCEPTS.find((c) => c.id === ref) ?? index().get(skillKey(ref));
}

/** The concept a skill is, by its name, then by any name it had before. */
export function conceptOfSkill(skill: Pick<Skill, "topic" | "aliases">): Concept | undefined {
  for (const name of [skill.topic, ...(skill.aliases ?? [])]) {
    const c = conceptOf(name);
    if (c) return c;
  }
  return undefined;
}

/**
 * Older areas, read as domains. Nothing is rewritten and nothing guessed:
 * "comprehension" meant reading or listening, and which one is unknown;
 * "curriculum" is the programme track (Bible stories), not an English domain;
 * "other" is other.
 */
const LEGACY_AREA: Partial<Record<SkillArea, Domain | null>> = {
  comprehension: null,
  curriculum: null,
  other: null,
};

/** The domain a skill belongs to: its concept's, then its area's. Null when unknown. */
export function domainOf(skill: Pick<Skill, "topic" | "aliases" | "area">): Domain | null {
  const concept = conceptOfSkill(skill);
  if (concept) return concept.domain;
  if (!skill.area || skill.area in LEGACY_AREA) return null;
  return (DOMAINS as readonly string[]).includes(skill.area) ? (skill.area as Domain) : null;
}
