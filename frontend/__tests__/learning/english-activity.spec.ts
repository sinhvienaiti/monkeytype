import { describe, expect, it } from "vitest";

import {
  englishActivityItemToPracticeItem,
  parseEnglishActivityDataset,
  setActiveEnglishActivityDataset,
} from "../../src/ts/learning/english-activity";
import {
  buildRichPracticeLearningEvents,
  prepareRichPracticeItems,
  validateRichPracticeAnswer,
} from "../../src/ts/learning/rich-practice";

const dataset = {
  version: 1,
  type: "typing-game:english-content:v1:activity-dataset",
  requestId: "english-monkeytype-contextual-usage-abc",
  createdAt: "2026-11-11T00:00:00.000Z",
  gameId: "monkeytype",
  activity: "contextual-usage",
  items: [
    {
      contentId: "ex.ctx.v2.0001",
      entityType: "sentence",
      entityId: "sent.v2.0001",
      promptText: "Choose the word that fits: I ___ coffee every morning.",
      answerText: "drink",
      acceptedAnswers: ["drink", "have"],
      gradingMode: "exact-normalized",
      cefr: "A1",
      learningFocus: "usage-discrimination",
      packId: "pack.restaurant-dining-a1",
      stage: "practice",
    },
    {
      contentId: "ex.open.v2.0002",
      entityType: "grammar",
      entityId: "gr.a2.past-simple",
      promptText: "Describe what you did yesterday.",
      answerText: "I visited my grandmother.",
      gradingMode: "guided-self-check",
      targetConfidence: "unverified-rotational",
    },
  ],
};

describe("Portal English activity datasets", () => {
  it("parses v1 payloads and keeps additive v2 fields", () => {
    const parsed = parseEnglishActivityDataset(dataset);
    expect(parsed?.items[0]).toMatchObject({
      acceptedAnswers: ["drink", "have"],
      gradingMode: "exact-normalized",
      learningFocus: "usage-discrimination",
      packId: "pack.restaurant-dining-a1",
      stage: "practice",
    });
    expect(parseEnglishActivityDataset({ type: "other" })).toBeNull();
    expect(() =>
      parseEnglishActivityDataset({ ...dataset, gameId: "recall-typing" }),
    ).toThrow(/not for monkeytype/u);
    expect(() =>
      parseEnglishActivityDataset({ ...dataset, activity: "vocabulary" }),
    ).toThrow(/not supported/u);
  });

  it("grades multi-answer items and reports to the parent-selected entity", async () => {
    const parsed = parseEnglishActivityDataset(dataset);
    if (parsed === null) throw new Error("dataset should parse");
    setActiveEnglishActivityDataset(parsed);
    const items = await prepareRichPracticeItems("english-activity");
    expect(items).toHaveLength(2);
    const first = items[0];
    if (first?.kind !== "exercise") throw new Error("expected exercise");
    expect(first.secondaryText).toContain("pack.restaurant-dining-a1");

    const validation = validateRichPracticeAnswer(first, "Have");
    expect(validation).toMatchObject({ correct: true, outcome: "correct", matchedAnswer: "have" });
    const events = buildRichPracticeLearningEvents({
      item: first,
      answer: "Have",
      validation,
      responseMs: 300,
      hintUsed: false,
      replayUsed: false,
      occurredAt: "2026-11-11T00:00:01.000Z",
    });
    expect(events).toEqual([
      expect.objectContaining({
        entityType: "sentence",
        entityId: "sent.v2.0001",
        activityType: "contextual-usage",
        result: "correct",
      }),
    ]);
    setActiveEnglishActivityDataset(null);
  });

  it("never records a wrong attempt for open guided answers", () => {
    const parsed = parseEnglishActivityDataset(dataset);
    if (parsed === null) throw new Error("dataset should parse");
    const item = englishActivityItemToPracticeItem(parsed.items[1] as never, parsed.activity);
    const validation = validateRichPracticeAnswer(item, "Yesterday I went hiking.");
    expect(validation).toMatchObject({ correct: false, outcome: "needs-review" });
    expect(
      buildRichPracticeLearningEvents({
        item,
        answer: "Yesterday I went hiking.",
        validation,
        responseMs: 10,
        hintUsed: false,
        replayUsed: false,
      }),
    ).toEqual([]);
  });
});
