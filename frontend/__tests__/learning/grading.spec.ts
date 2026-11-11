import { describe, expect, it } from "vitest";

import {
  evaluateEnglishAnswer,
  hasVerifiedTargetAttribution,
  indexBucketHex,
  normalizeEnglishForGrading,
} from "../../src/ts/learning/grading";

describe("English v2 grading", () => {
  it("treats meaning-preserving contractions and end punctuation as equivalent", () => {
    expect(normalizeEnglishForGrading("I can't go.")).toBe("i cannot go");
    const result = evaluateEnglishAnswer(
      { acceptedAnswers: ["I cannot go."] },
      "i can't go",
    );
    expect(result.outcome).toBe("correct");
    expect(result.matchedAnswer).toBe("I cannot go.");
  });

  it("accepts any authored alternative and explains case/punctuation misses", () => {
    const item = {
      acceptedAnswers: ["She works here.", "She works there."],
      normalization: { caseSensitive: true },
    };
    expect(evaluateEnglishAnswer(item, "She works there.").outcome).toBe("correct");
    expect(evaluateEnglishAnswer(item, "she works here.")).toMatchObject({
      outcome: "incorrect",
      reasonCode: "capitalization-mismatch",
    });
  });

  it("never marks guided self-check answers incorrect", () => {
    const result = evaluateEnglishAnswer(
      { acceptedAnswers: ["I think it is fine."], gradingMode: "guided-self-check" },
      "In my view it is okay.",
    );
    expect(result).toMatchObject({ outcome: "needs-review", autoGradable: false });
    expect(
      evaluateEnglishAnswer({ acceptedAnswers: ["yes"], gradingMode: "closed-choice" }, "no"),
    ).toMatchObject({ outcome: "incorrect", reasonCode: "wrong-choice" });
  });

  it("flags E11 rotational grammar attribution", () => {
    expect(
      hasVerifiedTargetAttribution({
        id: "ex.cloze.e11.01.456",
        sourceSentenceIds: ["sent.tatoeba.1"],
      }),
    ).toBe(false);
    expect(
      hasVerifiedTargetAttribution({
        id: "ex.cloze.e11.01.456",
        sourceSentenceIds: ["sent.gr.a1.0001"],
      }),
    ).toBe(true);
    expect(hasVerifiedTargetAttribution({ id: "ex.cloze.00000001" })).toBe(true);
    expect(
      hasVerifiedTargetAttribution({ id: "ex.cloze.00000001", targetConfidence: "unverified-rotational" }),
    ).toBe(false);
  });

  it("buckets ids exactly like the parent index generator", () => {
    // Values produced by shared/english-content/index-bucket.mjs.
    expect(indexBucketHex("chunk.00000056")).toBe("00");
    expect(indexBucketHex("col.00000290")).toBe("00");
    expect(indexBucketHex("sent.tatoeba.13855320")).toBe("66");
    expect(indexBucketHex("ex.cloze.e11.01.456")).toBe("4f");
    expect(indexBucketHex("")).toBe("0b");
  });
});
