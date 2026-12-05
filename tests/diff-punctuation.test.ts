import { describe, expect, it } from "vitest";
import { diffFrenchWords } from "@/lib/diff";

function statuses(tokens: { text: string; status: string }[], word: string) {
  const re = new RegExp(`^${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i");
  return tokens.filter((t) => re.test(t.text)).map((t) => t.status);
}

describe("Grade diffs do not paint an extra mark the learner already wrote", () => {
  it("treats attached ! as the same as French spaced !", () => {
    const tokens = diffFrenchWords("Rentrez-y vite!", "Rentrez-y vite !");

    expect(statuses(tokens, "!")).toEqual(["equal"]);
    expect(tokens.some((t) => t.status !== "equal")).toBe(false);
    expect(tokens.map((t) => t.text)).toEqual(["Rentrez-y", "vite", "!"]);
  });

  it("treats attached ? as the same as French spaced ?", () => {
    const tokens = diffFrenchWords("Restez-y prudemment?", "Restez-y prudemment ?");

    expect(statuses(tokens, "?")).toEqual(["equal"]);
    expect(tokens.some((t) => t.status !== "equal")).toBe(false);
  });

  it("does not insert a green ! when the learner omitted trailing punctuation the grade ignores", () => {
    const tokens = diffFrenchWords("Rentrez-y vite", "Rentrez-y vite !");

    expect(statuses(tokens, "!")).toEqual([]);
    expect(tokens.filter((t) => t.status !== "equal").map((t) => t.text)).toEqual([]);
  });

  it("still paints a real word mismatch next to matching punctuation", () => {
    const tokens = diffFrenchWords("Rentrez-y vite!", "Sortez-y vite !");

    expect(statuses(tokens, "Rentrez-y")).toEqual(["removed"]);
    expect(statuses(tokens, "Sortez-y")).toEqual(["added"]);
    expect(statuses(tokens, "vite")).toEqual(["equal"]);
    expect(statuses(tokens, "!")).toEqual(["equal"]);
  });
});
