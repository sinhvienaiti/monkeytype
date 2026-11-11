import { describe, expect, it } from "vitest";

import {
  buildRichPracticeLearningEvents,
  exerciseToRichPracticeItem,
  grammarToRichPracticeLesson,
  richPracticeHint,
  validateRichPracticeAnswer,
} from "../../src/ts/learning/rich-practice";

describe("Rich practice engine", () => {
  it("maps grammar lessons without losing bilingual concepts", () => {
    const lesson = grammarToRichPracticeLesson({
      schemaVersion: 1,
      id: "gr.a1.present-simple-routines",
      cefr: "A1",
      title: "Present Simple",
      objective: "Describe repeated routines clearly.",
      concept: {
        en: "Use it for repeated actions.",
        vi: "Dùng cho hành động lặp lại.",
      },
      formulae: ["Subject + base verb."],
      forms: { positive: ["I work at home."] },
    });

    expect(lesson).toMatchObject({
      kind: "lesson",
      id: "gr.a1.present-simple-routines",
      conceptVi: "Dùng cho hành động lặp lại.",
    });
    expect(lesson.examples).toEqual(["I work at home."]);
  });

  it("validates authored translation alternatives and emits stable events", () => {
    const item = exerciseToRichPracticeItem(
      {
        schemaVersion: 1,
        id: "ex.translation.00000001",
        type: "translation",
        prompt: "Dịch sang tiếng Anh.",
        targetIds: ["gr.a1.present-simple-routines"],
        acceptedAnswers: ["I work at home.", "I work from home."],
        sourceSentenceIds: ["sent.00000001"],
        cefr: "A1",
        targetConfidence: "verified",
      },
      "translation",
    );
    const validation = validateRichPracticeAnswer(item, "I work from home.");
    const events = buildRichPracticeLearningEvents({
      item,
      answer: "I work from home.",
      validation,
      responseMs: 420.4,
      hintUsed: false,
      replayUsed: false,
      occurredAt: "2026-10-03T00:00:00.000Z",
    });

    expect(validation.correct).toBe(true);
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({
      entityType: "grammar",
      entityId: "gr.a1.present-simple-routines",
      activityType: "translation",
      result: "correct",
      expectedAnswer: "I work from home.",
      responseMs: 420,
    });
    expect(events[1]).toMatchObject({
      entityType: "sentence",
      entityId: "sent.00000001",
    });
  });

  it("classifies listening mistakes as spelling and reveals Unicode safely", () => {
    const item = exerciseToRichPracticeItem(
      {
        schemaVersion: 1,
        id: "ex.listening.00000001",
        type: "listening-typing",
        prompt: "Listen and type.",
        targetIds: ["gr.a1.present-simple-routines"],
        acceptedAnswers: ["She works here."],
        sourceSentenceIds: ["sent.00000002"],
        targetConfidence: "verified",
      },
      "sentence-listening",
    );

    expect(validateRichPracticeAnswer(item, "She work here.")).toMatchObject({
      correct: false,
      errorType: "spelling",
    });
    expect(richPracticeHint(item, 0)).toEqual({
      revealed: "S",
      nextRevealedCharacters: 1,
    });
  });
});

describe("Rich practice v2 grading gates", () => {
  it("accepts contraction variants and skips grammar mastery for rotational E11 targets", () => {
    const item = exerciseToRichPracticeItem(
      {
        schemaVersion: 1,
        id: "ex.transformation.e11.03.0007",
        type: "transformation",
        prompt: "Rewrite: It is not possible.",
        targetIds: ["gr.b1.past-simple"],
        acceptedAnswers: ["It isn't possible.", "It cannot be."],
        sourceSentenceIds: ["sent.tatoeba.99"],
        cefr: "B1",
        targetConfidence: "unverified-rotational",
      },
      "transformation",
    );
    const validation = validateRichPracticeAnswer(item, "it is not possible");
    expect(validation).toMatchObject({ correct: true, outcome: "correct" });
    const events = buildRichPracticeLearningEvents({
      item,
      answer: "it is not possible",
      validation,
      responseMs: 10,
      hintUsed: false,
      replayUsed: false,
    });
    expect(events.map((event) => event.entityType)).toEqual(["sentence"]);
  });

  it("marks less suitable context choices as context errors", () => {
    const item = {
      ...exerciseToRichPracticeItem(
        {
          schemaVersion: 1,
          id: "ex.ctx.00000001",
          type: "contextual-usage",
          prompt: "I ___ coffee.",
          targetIds: ["gr.a1.present-simple-routines"],
          acceptedAnswers: ["drink"],
          sourceSentenceIds: [],
          targetConfidence: "verified",
        },
        "translation",
      ),
      activity: "contextual-usage",
    };
    expect(validateRichPracticeAnswer(item, "drinks")).toMatchObject({
      correct: false,
      outcome: "incorrect",
      errorType: "context",
    });
  });
});
