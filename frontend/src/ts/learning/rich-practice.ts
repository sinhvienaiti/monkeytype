import { getActiveEnglishActivityItems } from "./english-activity";
import {
  evaluateEnglishAnswer,
  hasVerifiedTargetAttribution,
  type EnglishGradingOutcome,
  type EnglishGradingReason,
} from "./grading";
import {
  loadPublishedGrammarLessons,
  loadPublishedPracticeExercises,
  type PublishedEnglishExercise,
  type PublishedEnglishExerciseType,
  type PublishedGrammarTopic,
} from "./rich-content";
import type {
  RichPracticeExerciseItem,
  RichPracticeItem,
  RichPracticeLessonItem,
  RichPracticeMode,
} from "./rich-practice-types";

export type {
  RichPracticeExerciseItem,
  RichPracticeItem,
  RichPracticeLessonItem,
  RichPracticeMode,
} from "./rich-practice-types";

export type RichPracticeValidation = {
  /** True only for `outcome === "correct"`. */
  correct: boolean;
  /** Three-way v2 outcome; `needs-review` never produces a v1 `wrong` event. */
  outcome: EnglishGradingOutcome;
  matchedAnswer?: string;
  normalizedAnswer: string;
  errorType?: string;
  reasonCode?: EnglishGradingReason;
  note?: string;
};

export type RichPracticeLearningEvent = {
  version: 1;
  entityType: "vocabulary" | "grammar" | "sentence";
  entityId: string;
  gameId: "monkeytype";
  activityType: string;
  result: "correct" | "wrong";
  occurredAt: string;
  responseMs: number;
  hintUsed: boolean;
  replayUsed: boolean;
  userAnswer: string;
  expectedAnswer: string;
  errorType?: string;
};

const exerciseTypeByMode: Record<
  Exclude<RichPracticeMode, "grammar-lesson" | "english-activity">,
  PublishedEnglishExerciseType
> = {
  translation: "translation",
  correction: "error-correction",
  transformation: "transformation",
  "sentence-listening": "listening-typing",
};

function exerciseTitle(mode: RichPracticeExerciseItem["mode"]): string {
  if (mode === "translation") return "Translation";
  if (mode === "correction") return "Error correction";
  if (mode === "transformation") return "Sentence transformation";
  if (mode === "english-activity") return "English activity";
  return "Listen and type";
}

export function exerciseToRichPracticeItem(
  exercise: PublishedEnglishExercise,
  mode: RichPracticeExerciseItem["mode"],
): RichPracticeExerciseItem {
  return {
    kind: "exercise",
    id: exercise.id,
    mode,
    title: exerciseTitle(mode),
    prompt: exercise.prompt,
    acceptedAnswers: [...exercise.acceptedAnswers],
    targetIds: [...exercise.targetIds],
    sourceSentenceIds: [...exercise.sourceSentenceIds],
    ...(exercise.cefr === undefined ? {} : { cefr: exercise.cefr }),
    activity: exercise.type,
    targetConfidence: exercise.targetConfidence,
    ...(exercise.gradingMode === undefined ? {} : { gradingMode: exercise.gradingMode }),
    ...(exercise.normalization === undefined ? {} : { normalization: exercise.normalization }),
  };
}

export function grammarToRichPracticeLesson(
  topic: PublishedGrammarTopic,
): RichPracticeLessonItem {
  const examples = [
    ...(topic.forms?.positive ?? []),
    ...(topic.forms?.negative ?? []),
    ...(topic.forms?.question ?? []),
  ];
  return {
    kind: "lesson",
    id: topic.id,
    mode: "grammar-lesson",
    title: topic.title,
    objective: topic.objective,
    conceptEn: topic.concept?.en ?? "",
    conceptVi: topic.concept?.vi ?? "",
    formulae: [...(topic.formulae ?? [])],
    whenToUse: [...(topic.whenToUse ?? [])],
    examples,
    cefr: topic.cefr,
  };
}

export async function prepareRichPracticeItems(
  mode: RichPracticeMode,
  cefr?: string,
  limit = 20,
): Promise<RichPracticeItem[]> {
  const bounded = Math.min(40, Math.max(1, Math.floor(limit)));
  if (mode === "english-activity") {
    return getActiveEnglishActivityItems().slice(0, 100);
  }
  if (mode === "grammar-lesson") {
    return (await loadPublishedGrammarLessons(cefr, bounded)).map(
      grammarToRichPracticeLesson,
    );
  }

  const type = exerciseTypeByMode[mode];
  return (
    await loadPublishedPracticeExercises([type], cefr, bounded)
  ).map((exercise) => exerciseToRichPracticeItem(exercise, mode));
}

function defaultErrorType(item: RichPracticeExerciseItem): string {
  if (item.activity === "contextual-usage") return "context";
  if (item.activity === "translation" || item.mode === "translation") return "translation";
  if (item.activity === "error-correction" || item.mode === "correction") return "correction";
  if (item.activity === "listening-typing" || item.mode === "sentence-listening") return "spelling";
  return "wrong-form";
}

export function validateRichPracticeAnswer(
  item: RichPracticeExerciseItem,
  answer: string,
): RichPracticeValidation {
  const evaluation = evaluateEnglishAnswer(item, answer);
  const normalizedAnswer = evaluation.normalizedInput;
  if (evaluation.outcome === "correct") {
    return {
      correct: true,
      outcome: "correct",
      normalizedAnswer,
      ...(evaluation.matchedAnswer === undefined ? {} : { matchedAnswer: evaluation.matchedAnswer }),
    };
  }
  if (evaluation.outcome === "needs-review") {
    return {
      correct: false,
      outcome: "needs-review",
      normalizedAnswer,
      reasonCode: "open-response-needs-review",
    };
  }
  const reason = evaluation.reasonCode;
  const errorType =
    reason === "less-suitable-context"
      ? "context"
      : reason === "punctuation-mismatch"
        ? "punctuation"
        : reason === "capitalization-mismatch" ||
            reason === "capitalization-and-punctuation-mismatch"
          ? "capitalization"
          : defaultErrorType(item);
  return {
    correct: false,
    outcome: "incorrect",
    normalizedAnswer,
    errorType,
    ...(reason === undefined ? {} : { reasonCode: reason }),
    ...(evaluation.note === undefined ? {} : { note: evaluation.note }),
  };
}

function activityType(item: RichPracticeExerciseItem): string {
  if (item.mode === "correction") return "error-correction";
  if (item.mode === "sentence-listening") return "listening-typing";
  if (item.mode === "english-activity") return item.activity;
  return item.mode;
}

export function buildRichPracticeLearningEvents(options: {
  item: RichPracticeExerciseItem;
  answer: string;
  validation: RichPracticeValidation;
  responseMs: number;
  hintUsed: boolean;
  replayUsed: boolean;
  occurredAt?: string;
}): RichPracticeLearningEvent[] {
  // Open / guided answers are never a v1 "wrong": nothing is recorded.
  if (options.validation.outcome === "needs-review") return [];

  const expectedAnswer =
    options.validation.matchedAnswer ?? options.item.acceptedAnswers[0];
  if (expectedAnswer === undefined) {
    throw new Error("Rich practice item has no accepted answer");
  }

  const common = {
    version: 1 as const,
    gameId: "monkeytype" as const,
    activityType: activityType(options.item),
    result: options.validation.correct ? ("correct" as const) : ("wrong" as const),
    occurredAt: options.occurredAt ?? new Date().toISOString(),
    responseMs: Math.max(0, Math.round(options.responseMs)),
    hintUsed: options.hintUsed,
    replayUsed: options.replayUsed,
    userAnswer: options.answer,
    expectedAnswer,
    ...(options.validation.errorType === undefined
      ? {}
      : { errorType: options.validation.errorType }),
  };

  const events: RichPracticeLearningEvent[] = [];
  if (options.item.entityType !== undefined && options.item.entityId !== undefined) {
    // Portal-authored dataset item: the parent already chose the entity.
    // Rotational grammar attribution is dropped rather than polluting mastery.
    if (
      options.item.entityType !== "grammar" ||
      hasVerifiedTargetAttribution(options.item)
    ) {
      events.push({
        ...common,
        entityType: options.item.entityType,
        entityId: options.item.entityId,
      });
    }
    return events;
  }
  if (hasVerifiedTargetAttribution(options.item)) {
    // E11 rotational gr.* assignments must not feed grammar mastery.
    for (const id of options.item.targetIds) {
      if (id.startsWith("gr.")) {
        events.push({ ...common, entityType: "grammar", entityId: id });
      }
    }
  }

  const sentenceId = options.item.sourceSentenceIds[0];
  if (sentenceId !== undefined) {
    events.push({
      ...common,
      entityType: "sentence",
      entityId: sentenceId,
    });
  }

  if (events.length === 0) {
    events.push({
      ...common,
      entityType: "sentence",
      entityId: options.item.id,
    });
  }
  return events;
}

export function richPracticeHint(
  item: RichPracticeExerciseItem,
  revealedCharacters: number,
): { revealed: string; nextRevealedCharacters: number } {
  const target = item.acceptedAnswers[0] ?? "";
  const characters = Array.from(target);
  const next = Math.min(
    characters.length,
    Math.max(0, revealedCharacters) + 1,
  );
  return {
    revealed: characters.slice(0, next).join(""),
    nextRevealedCharacters: next,
  };
}
