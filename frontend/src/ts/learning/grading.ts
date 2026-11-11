/**
 * Shared English v2 grading rules, ported from the parent repository
 * (`shared/english-content/grading.mjs`, `index-bucket.mjs`, `game-adapters.mjs`).
 * Keep the behaviour identical so Portal and Monkeytype grade the same way.
 */

export type EnglishGradingMode =
  | "exact-normalized"
  | "closed-choice"
  | "guided-self-check";

export type EnglishGradingOutcome = "correct" | "incorrect" | "needs-review";

export type EnglishTargetConfidence = "verified" | "unverified-rotational";

export type EnglishNormalizationOptions = {
  caseSensitive?: boolean;
  punctuationOptional?: boolean;
  contractionsEquivalent?: boolean;
};

export type EnglishGradableItem = {
  acceptedAnswers?: readonly string[];
  answerText?: string;
  gradingMode?: EnglishGradingMode;
  normalization?: EnglishNormalizationOptions;
  lessSuitableAlternatives?: ReadonlyArray<
    string | { text?: string; noteVi?: string }
  >;
};

export type EnglishGradingReason =
  | "empty-answer"
  | "less-suitable-context"
  | "punctuation-mismatch"
  | "capitalization-mismatch"
  | "capitalization-and-punctuation-mismatch"
  | "open-response-needs-review"
  | "wrong-choice"
  | "answer-mismatch";

export type EnglishGradingEvaluation = {
  outcome: EnglishGradingOutcome;
  mode: EnglishGradingMode;
  normalizedInput: string;
  matchedAnswer?: string;
  reasonCode?: EnglishGradingReason;
  note?: string;
  acceptedAnswers: string[];
  autoGradable: boolean;
};

export const ENGLISH_GRADING_MODES: readonly EnglishGradingMode[] = [
  "exact-normalized",
  "closed-choice",
  "guided-self-check",
];

const CONTRACTION_EXPANSIONS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bcan't\b/gi, "cannot"],
  [/\bwon't\b/gi, "will not"],
  [/\bshan't\b/gi, "shall not"],
  [/\bdon't\b/gi, "do not"],
  [/\bdoesn't\b/gi, "does not"],
  [/\bdidn't\b/gi, "did not"],
  [/\bisn't\b/gi, "is not"],
  [/\baren't\b/gi, "are not"],
  [/\bwasn't\b/gi, "was not"],
  [/\bweren't\b/gi, "were not"],
  [/\bhaven't\b/gi, "have not"],
  [/\bhasn't\b/gi, "has not"],
  [/\bhadn't\b/gi, "had not"],
  [/\bcouldn't\b/gi, "could not"],
  [/\bshouldn't\b/gi, "should not"],
  [/\bwouldn't\b/gi, "would not"],
  [/\bmustn't\b/gi, "must not"],
  [/\bi'm\b/gi, "i am"],
  [/\byou're\b/gi, "you are"],
  [/\bwe're\b/gi, "we are"],
  [/\bthey're\b/gi, "they are"],
  [/\bi've\b/gi, "i have"],
  [/\byou've\b/gi, "you have"],
  [/\bwe've\b/gi, "we have"],
  [/\bthey've\b/gi, "they have"],
  [/\bi'll\b/gi, "i will"],
  [/\byou'll\b/gi, "you will"],
  [/\bhe'll\b/gi, "he will"],
  [/\bshe'll\b/gi, "she will"],
  [/\bit'll\b/gi, "it will"],
  [/\bwe'll\b/gi, "we will"],
  [/\bthey'll\b/gi, "they will"],
];

function normalizeTypography(value: unknown): string {
  return (typeof value === "string" ? value : "")
    .normalize("NFC")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .trim()
    .replace(/\s+/g, " ")
    .replace(/\s+([,.;:!?])/g, "$1");
}

function expandContractions(value: string): string {
  let out = value;
  for (const [pattern, replacement] of CONTRACTION_EXPANSIONS) {
    out = out.replace(pattern, replacement);
  }
  return out;
}

export function normalizeEnglishForGrading(
  value: unknown,
  options: EnglishNormalizationOptions = {},
): string {
  let text = normalizeTypography(value);
  if (text === "") return "";
  if (options.caseSensitive !== true) text = text.toLocaleLowerCase("en-US");
  if (options.contractionsEquivalent !== false) text = expandContractions(text);
  if (options.punctuationOptional !== false) {
    text = text.replace(/[.!?]+$/u, "").trim();
  }
  return text.replace(/\s+/g, " ");
}

function acceptedList(item: EnglishGradableItem): string[] {
  const raw: string[] = [];
  for (const candidate of item.acceptedAnswers ?? []) {
    if (typeof candidate === "string" && candidate.trim() !== "") {
      raw.push(normalizeTypography(candidate));
    }
  }
  if (typeof item.answerText === "string" && item.answerText.trim() !== "") {
    const primary = normalizeTypography(item.answerText);
    if (!raw.includes(primary)) raw.unshift(primary);
  }
  return raw;
}

function isGradingMode(value: unknown): value is EnglishGradingMode {
  return (
    typeof value === "string" &&
    (ENGLISH_GRADING_MODES as readonly string[]).includes(value)
  );
}

/**
 * Evaluate a user answer against every accepted alternative with bounded,
 * meaning-preserving normalization. Open (`guided-self-check`) responses are
 * never marked incorrect: they come back as `needs-review`.
 */
export function evaluateEnglishAnswer(
  item: EnglishGradableItem,
  userAnswer: string,
): EnglishGradingEvaluation {
  const mode: EnglishGradingMode = isGradingMode(item.gradingMode)
    ? item.gradingMode
    : "exact-normalized";
  const normalization = item.normalization ?? {};
  const candidates = acceptedList(item);
  const rawInput = normalizeTypography(userAnswer);

  if (rawInput === "") {
    return {
      outcome: "incorrect",
      mode,
      normalizedInput: "",
      reasonCode: "empty-answer",
      acceptedAnswers: candidates,
      autoGradable: mode !== "guided-self-check",
    };
  }

  const normalizedInput = normalizeEnglishForGrading(rawInput, normalization);
  for (const candidate of candidates) {
    if (normalizeEnglishForGrading(candidate, normalization) === normalizedInput) {
      return {
        outcome: "correct",
        mode,
        matchedAnswer: candidate,
        normalizedInput,
        acceptedAnswers: candidates,
        autoGradable: true,
      };
    }
  }

  for (const alt of item.lessSuitableAlternatives ?? []) {
    const altText = typeof alt === "string" ? alt : alt.text;
    if (
      typeof altText === "string" &&
      normalizeEnglishForGrading(altText, normalization) === normalizedInput
    ) {
      const note = typeof alt === "object" ? alt.noteVi : undefined;
      return {
        outcome: "incorrect",
        mode,
        normalizedInput,
        reasonCode: "less-suitable-context",
        ...(note === undefined ? {} : { note }),
        acceptedAnswers: candidates,
        autoGradable: true,
      };
    }
  }

  if (
    normalization.caseSensitive === true ||
    normalization.punctuationOptional === false
  ) {
    const loose: EnglishNormalizationOptions = {
      caseSensitive: false,
      punctuationOptional: true,
      contractionsEquivalent: normalization.contractionsEquivalent !== false,
    };
    const looseInput = normalizeEnglishForGrading(rawInput, loose);
    for (const candidate of candidates) {
      if (normalizeEnglishForGrading(candidate, loose) !== looseInput) continue;
      const punctOnly =
        normalizeEnglishForGrading(rawInput, { ...normalization, punctuationOptional: true }) ===
        normalizeEnglishForGrading(candidate, { ...normalization, punctuationOptional: true });
      const caseOnly =
        normalizeEnglishForGrading(rawInput, { ...normalization, caseSensitive: false }) ===
        normalizeEnglishForGrading(candidate, { ...normalization, caseSensitive: false });
      return {
        outcome: "incorrect",
        mode,
        normalizedInput,
        reasonCode: punctOnly
          ? "punctuation-mismatch"
          : caseOnly
            ? "capitalization-mismatch"
            : "capitalization-and-punctuation-mismatch",
        acceptedAnswers: candidates,
        autoGradable: true,
      };
    }
  }

  if (mode === "guided-self-check") {
    return {
      outcome: "needs-review",
      mode,
      normalizedInput,
      reasonCode: "open-response-needs-review",
      acceptedAnswers: candidates,
      autoGradable: false,
    };
  }

  return {
    outcome: "incorrect",
    mode,
    normalizedInput,
    reasonCode: mode === "closed-choice" ? "wrong-choice" : "answer-mismatch",
    acceptedAnswers: candidates,
    autoGradable: true,
  };
}

/**
 * E11 cloze / transformation / error-correction slices assigned `gr.*`
 * targets round-robin by CEFR. Their grammar attribution is only trustworthy
 * when the source sentence itself is a curated grammar sentence (`sent.gr*`)
 * or the record is explicitly marked `verified`.
 */
export function hasVerifiedTargetAttribution(record: {
  id?: string;
  targetConfidence?: string;
  sourceSentenceIds?: readonly string[];
}): boolean {
  const id = record.id ?? "";
  if (record.targetConfidence === "verified") return true;
  if (record.targetConfidence === "unverified-rotational") return false;
  if (
    id.startsWith("ex.cloze.e11.") ||
    id.startsWith("ex.transformation.e11.") ||
    id.startsWith("err.e11.")
  ) {
    return (record.sourceSentenceIds?.[0] ?? "").startsWith("sent.gr");
  }
  return true;
}

const encoder = new TextEncoder();

/**
 * Deterministic 2-hex-digit bucket ("00".."ff"): UTF-8 FNV-1a + avalanche mix.
 * Must stay byte-identical to the parent repository's `indexBucketHex`.
 */
export function indexBucketHex(id: string): string {
  const bytes = encoder.encode(id);
  let h = 0x811c9dc5;
  for (const byte of bytes) {
    h ^= byte;
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h & 0xff).toString(16).padStart(2, "0");
}
