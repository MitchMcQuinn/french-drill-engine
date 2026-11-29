import { describe, expect, it } from "vitest";
import { diffFrenchWords } from "@/lib/diff";

const CLAIRE = { subjectLemma: "Claire et Sophie", subjectPronoun: "elles", pastParticiple: "descendu" };
const ETUDIANTS = { subjectLemma: "Les étudiants", subjectPronoun: "ils", pastParticiple: "sorti" };

function texts(tokens: { text: string; status: string }[], status?: string) {
  return tokens
    .filter((t) => (status ? t.status === status : true))
    .map((t) => t.text.replace(/[.!?,;]+$/g, "").toLowerCase());
}

describe("Grade diffs show y/en clitic moves", () => {
  it("paints misplaced y as removed + inserted, not as an equal token hiding behind aux paint", () => {
    // Novice-test drill 6 Line 2: Elles ont y descendues… vs Elles y sont descendues…
    const tokens = diffFrenchWords(
      "Elles ont y descendues pour chercher des livres rares.",
      "Elles y sont descendues pour chercher des livres rares.",
      CLAIRE
    );

    const yStatuses = tokens
      .filter((t) => /^y\.?$/i.test(t.text))
      .map((t) => t.status);
    expect(yStatuses).toEqual(["removed", "added"]);

    expect(texts(tokens, "removed")).toEqual(expect.arrayContaining(["ont", "y"]));
    expect(texts(tokens, "added")).toEqual(expect.arrayContaining(["y", "sont"]));
    expect(texts(tokens, "equal")).not.toContain("y");
  });

  it("paints misplaced en as removed + inserted", () => {
    const tokens = diffFrenchWords(
      "Il a en sorti immédiatement.",
      "Il en a sorti immédiatement.",
      { subjectLemma: "Julien", subjectPronoun: "il", pastParticiple: "sorti" }
    );

    expect(
      tokens.filter((t) => /^en\.?$/i.test(t.text)).map((t) => t.status)
    ).toEqual(["removed", "added"]);
    expect(texts(tokens, "removed")).toEqual(expect.arrayContaining(["a", "en"]));
    expect(texts(tokens, "added")).toEqual(expect.arrayContaining(["en", "a"]));
  });

  it("still shows the y move when the auxiliary itself is unchanged", () => {
    const tokens = diffFrenchWords(
      "Elles sont y descendues pour chercher des livres rares.",
      "Elles y sont descendues pour chercher des livres rares.",
      CLAIRE
    );

    expect(
      tokens.filter((t) => /^y\.?$/i.test(t.text)).map((t) => t.status)
    ).toEqual(["removed", "added"]);
    expect(texts(tokens, "removed")).toEqual(expect.arrayContaining(["sont", "y"]));
    expect(texts(tokens, "added")).toEqual(expect.arrayContaining(["y", "sont"]));
  });

  it("keeps y equal when only the auxiliary is wrong", () => {
    const tokens = diffFrenchWords(
      "Elles y ont descendues pour chercher des livres rares.",
      "Elles y sont descendues pour chercher des livres rares.",
      CLAIRE
    );

    const ys = tokens.filter((t) => /^y\.?$/i.test(t.text));
    expect(ys).toHaveLength(1);
    expect(ys[0]?.status).toBe("equal");
    expect(texts(tokens, "removed")).toEqual(["ont"]);
    expect(texts(tokens, "added")).toEqual(["sont"]);
  });

  it("shows a missing y as inserted only", () => {
    const tokens = diffFrenchWords(
      "Elles sont descendues pour chercher des livres rares.",
      "Elles y sont descendues pour chercher des livres rares.",
      CLAIRE
    );

    expect(texts(tokens, "removed")).not.toContain("y");
    expect(texts(tokens, "added")).toEqual(["y"]);
  });
});

describe("Grade diffs do not strike a correct Les", () => {
  it("paints etudiants vs étudiants without striking Les or duplicating the NP", () => {
    // Collapse used to fail on etudiants vs étudiants and LCS replaced the whole NP,
    // striking a correct Les. Inner-token paint keeps Les equal and shows the accent.
    const tokens = diffFrenchWords(
      "Les etudiants ne sont pas sortis l'ordinateur de la salle de classe.",
      "Les étudiants n'ont pas sorti l'ordinateur de la salle de classe.",
      ETUDIANTS
    );

    expect(tokens.some((t) => t.status === "removed" && /^les$/i.test(t.text))).toBe(
      false
    );
    expect(
      tokens.some(
        (t) => t.status === "added" && /les étudiants/i.test(t.text)
      )
    ).toBe(false);

    const les = tokens.find((t) => /^les$/i.test(t.text));
    expect(les?.status).toBe("equal");
    expect(
      tokens.some((t) => t.status === "removed" && /^etudiants\.?$/i.test(t.text))
    ).toBe(true);
    expect(
      tokens.some((t) => t.status === "added" && /^étudiants\.?$/i.test(t.text))
    ).toBe(true);
  });
});
