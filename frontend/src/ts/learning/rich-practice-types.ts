import type {
  EnglishGradingMode,
  EnglishNormalizationOptions,
  EnglishTargetConfidence,
} from "./grading";

export type RichPracticeMode =
  | "grammar-lesson"
  | "translation"
  | "correction"
  | "transformation"
  | "sentence-listening"
  | "english-activity";

export type RichPracticeExerciseItem = {
  kind: "exercise";
  id: string;
  mode: Exclude<RichPracticeMode, "grammar-lesson">;
  title: string;
  prompt: string;
  /** Optional second line (Vietnamese meaning, pack stage, ...). */
  secondaryText?: string;
  acceptedAnswers: string[];
  targetIds: string[];
  sourceSentenceIds: string[];
  cefr?: string;
  /** Published activity id used for `activityType` in v1 learning events. */
  activity: string;
  targetConfidence: EnglishTargetConfidence;
  gradingMode?: EnglishGradingMode;
  normalization?: EnglishNormalizationOptions;
  /** Explicit v1 entity override from a Portal activity dataset. */
  entityType?: "vocabulary" | "grammar" | "sentence";
  entityId?: string;
  audioText?: string;
};

export type RichPracticeLessonItem = {
  kind: "lesson";
  id: string;
  mode: "grammar-lesson";
  title: string;
  objective: string;
  conceptEn: string;
  conceptVi: string;
  formulae: string[];
  whenToUse: string[];
  examples: string[];
  cefr: string;
};

export type RichPracticeItem =
  | RichPracticeExerciseItem
  | RichPracticeLessonItem;

