/**
 * Portal `/english` -> Monkeytype activity datasets
 * (`typing-game:english-content:v1:activity-dataset`).
 *
 * The parent picks the records (activity, CEFR, Topic Pack, random seed);
 * Monkeytype only grades them with the shared v2 rules and reports v1
 * attempts. The v1 ABI (`answerText: string`) stays intact; the additive v2
 * fields (`acceptedAnswers[]`, `gradingMode`, `targetConfidence`,
 * `learningFocus`, `packId`, `stage`) are preserved, never discarded.
 */
import type { EnglishGradingMode, EnglishNormalizationOptions } from "./grading";
import type { RichPracticeExerciseItem } from "./rich-practice-types";

export const ENGLISH_ACTIVITY_DATASET_MESSAGE =
  "typing-game:english-content:v1:activity-dataset";
export const ENGLISH_ACTIVITY_READY_MESSAGE =
  "typing-game:english-content:v1:activity-ready";
export const ENGLISH_ACTIVITY_ERROR_MESSAGE =
  "typing-game:english-content:v1:activity-error";

export const MONKEYTYPE_ENGLISH_ACTIVITIES = [
  "grammar-topic",
  "example-typing",
  "translation",
  "cloze",
  "error-correction",
  "sentence-building",
  "transformation",
  "listening-typing",
  "contextual-usage",
  "collocation",
  "verb-pattern",
  "phrasal-verb",
  "idiom",
  "chunk",
] as const;

export type MonkeytypeEnglishActivity =
  (typeof MONKEYTYPE_ENGLISH_ACTIVITIES)[number];

const ENTITY_TYPES = new Set(["vocabulary", "grammar", "sentence"]);
const CEFR_LEVELS = new Set(["A1", "A2", "B1", "B2", "C1", "C2"]);
const GRADING_MODES = new Set<EnglishGradingMode>([
  "exact-normalized",
  "closed-choice",
  "guided-self-check",
]);
const LEARNING_FOCUSES = new Set([
  "typing-fluency",
  "recognition",
  "recall",
  "usage-discrimination",
  "comprehension",
  "production",
]);
const REQUEST_ID_PATTERN = /^[A-Za-z0-9._:-]{1,100}$/u;

export type EnglishActivityItem = {
  contentId: string;
  entityType: "vocabulary" | "grammar" | "sentence";
  entityId: string;
  promptText: string;
  answerText: string;
  meaningVi?: string;
  ipa?: string;
  audioText?: string;
  acceptedAnswers?: string[];
  gradingMode?: EnglishGradingMode;
  normalization?: EnglishNormalizationOptions;
  cefr?: string;
  targetConfidence?: "verified" | "unverified-rotational";
  learningFocus?: string;
  packId?: string;
  stage?: string;
};

export type EnglishActivityDataset = {
  version: 1;
  type: typeof ENGLISH_ACTIVITY_DATASET_MESSAGE;
  requestId: string;
  createdAt: string;
  gameId: "monkeytype";
  activity: MonkeytypeEnglishActivity;
  items: EnglishActivityItem[];
};

function plainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function cleanText(value: unknown, field: string, maxLength = 2000): string {
  if (typeof value !== "string") throw new TypeError(`${field} must be a string`);
  const cleaned = value.normalize("NFC").trim().replace(/\s+/g, " ");
  if (cleaned === "" || cleaned.length > maxLength) {
    throw new TypeError(`${field} is invalid`);
  }
  return cleaned;
}

function optionalText(
  value: unknown,
  field: string,
  maxLength = 2000,
): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  return cleanText(value, field, maxLength);
}

function parseAcceptedAnswers(value: unknown): string[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length === 0) {
    throw new TypeError("acceptedAnswers must be a non-empty array");
  }
  const out: string[] = [];
  for (const item of value) {
    const cleaned = cleanText(item, "acceptedAnswers[]");
    if (!out.includes(cleaned)) out.push(cleaned);
  }
  return out;
}

function parseNormalization(
  value: unknown,
): EnglishNormalizationOptions | undefined {
  if (value === undefined) return undefined;
  if (!plainObject(value)) throw new TypeError("normalization must be an object");
  const out: EnglishNormalizationOptions = {};
  for (const flag of [
    "caseSensitive",
    "punctuationOptional",
    "contractionsEquivalent",
  ] as const) {
    const raw = value[flag];
    if (raw === undefined) continue;
    if (typeof raw !== "boolean") {
      throw new TypeError(`normalization.${flag} must be boolean`);
    }
    out[flag] = raw;
  }
  return Object.keys(out).length === 0 ? undefined : out;
}

function defaultEntityType(
  activity: MonkeytypeEnglishActivity,
): EnglishActivityItem["entityType"] {
  if (activity === "grammar-topic") return "grammar";
  return "sentence";
}

export function parseEnglishActivityItem(
  value: unknown,
  activity: MonkeytypeEnglishActivity,
): EnglishActivityItem {
  if (!plainObject(value)) throw new TypeError("English activity item must be an object");
  const contentId = cleanText(value["contentId"], "contentId", 200);
  const promptText = cleanText(value["promptText"], "promptText");
  const answerText = cleanText(value["answerText"], "answerText");
  const entityType = value["entityType"] ?? defaultEntityType(activity);
  if (typeof entityType !== "string" || !ENTITY_TYPES.has(entityType)) {
    throw new TypeError("English activity entityType is invalid");
  }
  const defaultEntityId =
    entityType === "vocabulary"
      ? answerText.normalize("NFKC").toLocaleLowerCase("en-US")
      : contentId;
  const entityId = cleanText(value["entityId"] ?? defaultEntityId, "entityId", 200);
  if (entityType === "grammar" && !entityId.startsWith("gr.")) {
    throw new TypeError("Grammar activity entityId must use a gr.* id");
  }
  const gradingMode = value["gradingMode"];
  if (
    gradingMode !== undefined &&
    (typeof gradingMode !== "string" || !GRADING_MODES.has(gradingMode as EnglishGradingMode))
  ) {
    throw new TypeError("gradingMode is invalid");
  }
  const cefr = value["cefr"];
  if (cefr !== undefined && (typeof cefr !== "string" || !CEFR_LEVELS.has(cefr))) {
    throw new TypeError("cefr is invalid");
  }
  const learningFocus = value["learningFocus"];
  if (
    learningFocus !== undefined &&
    (typeof learningFocus !== "string" || !LEARNING_FOCUSES.has(learningFocus))
  ) {
    throw new TypeError("learningFocus is invalid");
  }
  const targetConfidence = value["targetConfidence"];
  if (
    targetConfidence !== undefined &&
    targetConfidence !== "verified" &&
    targetConfidence !== "unverified-rotational"
  ) {
    throw new TypeError("targetConfidence is invalid");
  }
  const meaningVi = optionalText(value["meaningVi"], "meaningVi");
  const ipa = optionalText(value["ipa"], "ipa", 300);
  const audioText = optionalText(value["audioText"], "audioText");
  const acceptedAnswers = parseAcceptedAnswers(value["acceptedAnswers"]);
  const normalization = parseNormalization(value["normalization"]);
  const packId = optionalText(value["packId"], "packId", 120);
  const stage = optionalText(value["stage"], "stage", 40);

  return {
    contentId,
    entityType: entityType as EnglishActivityItem["entityType"],
    entityId,
    promptText,
    answerText,
    ...(meaningVi === undefined ? {} : { meaningVi }),
    ...(ipa === undefined ? {} : { ipa }),
    ...(audioText === undefined ? {} : { audioText }),
    ...(acceptedAnswers === undefined ? {} : { acceptedAnswers }),
    ...(gradingMode === undefined ? {} : { gradingMode: gradingMode as EnglishGradingMode }),
    ...(normalization === undefined ? {} : { normalization }),
    ...(cefr === undefined ? {} : { cefr }),
    ...(targetConfidence === undefined ? {} : { targetConfidence }),
    ...(learningFocus === undefined ? {} : { learningFocus }),
    ...(packId === undefined ? {} : { packId }),
    ...(stage === undefined ? {} : { stage }),
  };
}

/** Returns null for unrelated messages; throws for malformed datasets. */
export function parseEnglishActivityDataset(
  value: unknown,
): EnglishActivityDataset | null {
  if (!plainObject(value) || value["type"] !== ENGLISH_ACTIVITY_DATASET_MESSAGE) {
    return null;
  }
  if (value["version"] !== 1) {
    throw new TypeError("English activity dataset version is invalid");
  }
  if (value["gameId"] !== "monkeytype") {
    throw new TypeError("English activity dataset is not for monkeytype");
  }
  const activity = value["activity"];
  if (
    typeof activity !== "string" ||
    !(MONKEYTYPE_ENGLISH_ACTIVITIES as readonly string[]).includes(activity)
  ) {
    throw new TypeError("English activity is not supported by monkeytype");
  }
  const requestId = value["requestId"];
  if (typeof requestId !== "string" || !REQUEST_ID_PATTERN.test(requestId)) {
    throw new TypeError("English activity requestId is invalid");
  }
  const createdAt = value["createdAt"];
  const createdDate =
    typeof createdAt === "string" || typeof createdAt === "number"
      ? new Date(createdAt)
      : new Date(Number.NaN);
  if (Number.isNaN(createdDate.getTime())) {
    throw new TypeError("English activity createdAt is invalid");
  }
  const rawItems = value["items"];
  if (!Array.isArray(rawItems) || rawItems.length === 0 || rawItems.length > 100) {
    throw new TypeError("English activity items must contain 1 to 100 records");
  }
  const typedActivity = activity as MonkeytypeEnglishActivity;
  const seen = new Set<string>();
  const items = rawItems.map((item) => {
    const parsed = parseEnglishActivityItem(item, typedActivity);
    if (seen.has(parsed.contentId)) {
      throw new TypeError("English activity contentId is duplicated");
    }
    seen.add(parsed.contentId);
    return parsed;
  });
  return {
    version: 1,
    type: ENGLISH_ACTIVITY_DATASET_MESSAGE,
    requestId,
    createdAt: createdDate.toISOString(),
    gameId: "monkeytype",
    activity: typedActivity,
    items,
  };
}

function activityTitle(activity: MonkeytypeEnglishActivity): string {
  switch (activity) {
    case "translation":
      return "Translation";
    case "error-correction":
      return "Error correction";
    case "transformation":
      return "Sentence transformation";
    case "listening-typing":
      return "Listen and type";
    case "cloze":
      return "Cloze";
    case "sentence-building":
      return "Sentence building";
    case "contextual-usage":
      return "Contextual usage";
    case "grammar-topic":
      return "Grammar topic";
    case "example-typing":
      return "Example typing";
    default:
      return activity
        .split("-")
        .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
        .join(" ");
  }
}

export function englishActivityItemToPracticeItem(
  item: EnglishActivityItem,
  activity: MonkeytypeEnglishActivity,
): RichPracticeExerciseItem {
  const acceptedAnswers = [...(item.acceptedAnswers ?? [])];
  if (!acceptedAnswers.includes(item.answerText)) {
    acceptedAnswers.unshift(item.answerText);
  }
  const secondary = [
    item.meaningVi ?? "",
    item.packId === undefined
      ? ""
      : `${item.packId}${item.stage === undefined ? "" : ` · ${item.stage}`}`,
  ]
    .filter(Boolean)
    .join(" · ");
  return {
    kind: "exercise",
    id: item.contentId,
    mode: "english-activity",
    title: activityTitle(activity),
    prompt: item.promptText,
    ...(secondary === "" ? {} : { secondaryText: secondary }),
    acceptedAnswers,
    targetIds: item.entityType === "grammar" ? [item.entityId] : [],
    sourceSentenceIds: item.entityType === "sentence" ? [item.entityId] : [],
    ...(item.cefr === undefined ? {} : { cefr: item.cefr }),
    activity,
    targetConfidence: item.targetConfidence ?? "verified",
    ...(item.gradingMode === undefined ? {} : { gradingMode: item.gradingMode }),
    ...(item.normalization === undefined ? {} : { normalization: item.normalization }),
    entityType: item.entityType,
    entityId: item.entityId,
    ...(item.audioText === undefined ? {} : { audioText: item.audioText }),
  };
}

let activeDataset: EnglishActivityDataset | null = null;
let activeItems: RichPracticeExerciseItem[] = [];

export function setActiveEnglishActivityDataset(
  dataset: EnglishActivityDataset | null,
): RichPracticeExerciseItem[] {
  activeDataset = dataset;
  activeItems =
    dataset === null
      ? []
      : dataset.items.map((item) =>
          englishActivityItemToPracticeItem(item, dataset.activity),
        );
  return activeItems;
}

export function getActiveEnglishActivityDataset(): EnglishActivityDataset | null {
  return activeDataset;
}

export function getActiveEnglishActivityItems(): readonly RichPracticeExerciseItem[] {
  return activeItems;
}
