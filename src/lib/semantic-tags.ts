export interface SemanticTagOption {
  tag: string;
  title: string;
  description: string;
  example: string;
}

export const SEMANTIC_TAG_OPTIONS: SemanticTagOption[] = [
  {
    tag: "#portable_object",
    title: "Portable Object",
    description: "Physical items that can be carried, moved, bought, or sent.",
    example: "la valise, les cartons, les lettres",
  },
  {
    tag: "#location",
    title: "Location / Place",
    description: "Rooms, buildings, or places where an action happens or that you enter, leave, or arrive at.",
    example: "la gare, la cave, la bibliothèque, l'hôtel",
  },
  {
    tag: "#stairs_path",
    title: "Stairs & Pathways",
    description: "Steps, staircases, or paths you can go up, go down, or descend.",
    example: "l'escalier, les marches",
  },
  {
    tag: "#vehicle",
    title: "Vehicle",
    description: "Modes of transport you can board, bring inside, or approach.",
    example: "la voiture, le vélo",
  },
  {
    tag: "#food",
    title: "Food & Drink",
    description: "Edible items you can buy, prepare, flip, or get used to.",
    example: "la tarte, les crêpes, le fromage",
  },
  {
    tag: "#tool",
    title: "Tool & Device",
    description: "Instruments or devices you can make use of (se servir de).",
    example: "l'ordinateur, le dictionnaire, la clé",
  },
  {
    tag: "#pet",
    title: "Pet / Animal",
    description: "Animals you can take outside or take care of.",
    example: "le chien",
  },
  {
    tag: "#event",
    title: "Event & Occasion",
    description: "Gatherings, trips, or milestones you can prepare or remember.",
    example: "la réunion, les vacances",
  },
  {
    tag: "#topic",
    title: "Topic & Subject",
    description: "Subjects, fields, or proposals you can be interested in or oppose.",
    example: "la politique, l'architecture, la proposition",
  },
  {
    tag: "#abstract",
    title: "Abstract Concept",
    description: "Non-physical ideas, mistakes, sounds, or realizations.",
    example: "l'erreur, le bruit, la proposition",
  },
  {
    tag: "#human",
    title: "Person / Human",
    description: "People or professions acting as human referents.",
    example: "la cuisinière, le voisin, l'ami",
  },
];

export function getSemanticTagTitle(tag: string): string {
  const found = SEMANTIC_TAG_OPTIONS.find((opt) => opt.tag === tag);
  if (found) return found.title;
  return tag
    .replace(/^#/, "")
    .split("_")
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ""))
    .join(" ");
}
