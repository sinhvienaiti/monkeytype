import {
  hasVerifiedTargetAttribution,
  indexBucketHex,
  type EnglishGradingMode,
  type EnglishNormalizationOptions,
  type EnglishTargetConfidence,
} from "./grading";
import type { SentenceBuilderExercise } from "./sentence-builder";

const DEFAULT_BASE_URL = "https://typing-game.local/english-content";

type RuntimeDataset = "sentences" | "grammar" | "phrases" | "dictionary";
type RuntimeShard = {
  id: string;
  path: string;
  count: number;
  bytes?: number;
  sha256?: string;
};
type RuntimeManifest = {
  schemaVersion: 1;
  contentVersion: string;
  dataset: RuntimeDataset;
  count: number;
  shards: RuntimeShard[];
};

export type PublishedEnglishExerciseType =
  | "cloze"
  | "error-correction"
  | "sentence-building"
  | "translation"
  | "transformation"
  | "listening-typing"
  | "contextual-usage"
  | "collocation"
  | "grammar-typing";

export type PublishedEnglishSentence = {
  schemaVersion: 1;
  id: string;
  text: string;
  cefr?: string;
  contexts?: string[];
  register?: string[];
  grammarIds?: string[];
  lexicalIds?: string[];
};


export type PublishedGrammarTopic = {
  schemaVersion: 1;
  id: string;
  cefr: string;
  title: string;
  objective: string;
  concept?: { en?: string; vi?: string };
  formulae?: string[];
  whenToUse?: string[];
  forms?: {
    positive?: string[];
    negative?: string[];
    question?: string[];
  };
  variations?: string[];
  exampleIds?: string[];
  exerciseIds?: string[];
};

export type PublishedEnglishExercise = {
  schemaVersion: 1;
  id: string;
  type: PublishedEnglishExerciseType;
  prompt: string;
  targetIds: string[];
  acceptedAnswers: string[];
  sourceSentenceIds: string[];
  cefr?: string;
  targetConfidence: EnglishTargetConfidence;
  gradingMode?: EnglishGradingMode;
  normalization?: EnglishNormalizationOptions;
};

export type RichContentResponse = Pick<Response, "ok" | "status" | "json"> & {
  text?: () => Promise<string>;
};

export type RichContentFetcher = (
  input: string,
  init?: RequestInit,
) => Promise<RichContentResponse>;

export type RichContentClientOptions = {
  fetcher?: RichContentFetcher;
  baseUrl?: string;
  /** Parallel shard/bucket requests (default 4). */
  maxConcurrency?: number;
  /** Bounded LRU size for runtime shards (default 24). */
  maxCachedShards?: number;
  /** Bounded LRU size for by-id buckets (default 32). */
  maxCachedBuckets?: number;
  /** Lock the session to one contentVersion; otherwise the first seen is pinned. */
  pinnedContentVersion?: string;
  /** Deterministic shard/record selection seed (default: random per client). */
  seed?: number;
  /** Verify shard bytes/sha256 from manifest when the response exposes text() (default true). */
  verifyIntegrity?: boolean;
};

export type RichContextClozeExercise = {
  version: 1;
  id: string;
  passageId: string;
  level: number;
  cefr: string;
  topic: string;
  sentence: string;
  maskedSentence: string;
  target: string;
  acceptedAnswers?: string[];
  entityType: "vocabulary" | "grammar" | "sentence";
  entityId: string;
  grammarId?: string;
  targetConfidence: EnglishTargetConfidence;
  gradingMode?: EnglishGradingMode;
  normalization?: EnglishNormalizationOptions;
};

export type RichEnglishContentClient = {
  loadSentences: () => Promise<PublishedEnglishSentence[]>;
  loadExercises: (
    types?: readonly PublishedEnglishExerciseType[],
  ) => Promise<PublishedEnglishExercise[]>;
  loadGrammarTopics: () => Promise<PublishedGrammarTopic[]>;
  loadPublishedPracticeExercises: (
    types: readonly PublishedEnglishExerciseType[],
    cefr?: string,
    maxExercises?: number,
  ) => Promise<PublishedEnglishExercise[]>;
  loadPublishedGrammarLessons: (
    cefr?: string,
    maxTopics?: number,
  ) => Promise<PublishedGrammarTopic[]>;
  loadPublishedContextClozeExercises: (
    cefr: string,
    maxExercises: number,
  ) => Promise<RichContextClozeExercise[]>;
  loadPublishedSentenceBuilderExercise: (
    cefr?: string,
  ) => Promise<SentenceBuilderExercise | null>;
  resolveSentencesByIds: (
    ids: readonly string[],
  ) => Promise<Map<string, PublishedEnglishSentence>>;
  getPinnedContentVersion: () => string | null;
};

function plainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function nonEmpty(value: unknown, field: string): string {
  if (typeof value !== "string" || value.trim() === "") {
    throw new TypeError(`${field} must be a non-empty string`);
  }
  return value.normalize("NFC").trim();
}

function stringArray(value: unknown, field: string): string[] {
  if (!Array.isArray(value)) throw new TypeError(`${field} must be an array`);
  return value.map((item) => nonEmpty(item, `${field}[]`));
}

function parseManifest(value: unknown, dataset: RuntimeDataset): RuntimeManifest {
  if (
    !plainObject(value) ||
    value["schemaVersion"] !== 1 ||
    value["dataset"] !== dataset ||
    !Number.isInteger(value["count"]) ||
    !Array.isArray(value["shards"])
  ) {
    throw new TypeError(`Invalid ${dataset} runtime manifest`);
  }
  const shards: RuntimeShard[] = value["shards"].map((raw) => {
    if (
      !plainObject(raw) ||
      typeof raw["id"] !== "string" ||
      raw["id"].trim() === "" ||
      typeof raw["path"] !== "string" ||
      raw["path"].trim() === "" ||
      !Number.isInteger(raw["count"])
    ) {
      throw new TypeError(`Invalid ${dataset} runtime shard`);
    }
    const bytes = raw["bytes"];
    const sha256 = raw["sha256"];
    if (bytes !== undefined && (!Number.isInteger(bytes) || (bytes as number) < 0)) {
      throw new TypeError(`Invalid ${dataset} runtime shard bytes`);
    }
    if (sha256 !== undefined && (typeof sha256 !== "string" || !/^[a-f0-9]{64}$/u.test(sha256))) {
      throw new TypeError(`Invalid ${dataset} runtime shard sha256`);
    }
    return {
      id: raw["id"],
      path: raw["path"],
      count: raw["count"] as number,
      ...(bytes === undefined ? {} : { bytes: bytes as number }),
      ...(sha256 === undefined ? {} : { sha256 }),
    };
  });
  const count = value["count"] as number;
  if (count < 0 || shards.reduce((sum, shard) => sum + shard.count, 0) !== count) {
    throw new TypeError(`Invalid ${dataset} runtime manifest count`);
  }
  return {
    schemaVersion: 1,
    contentVersion: nonEmpty(value["contentVersion"], "contentVersion"),
    dataset,
    count,
    shards,
  };
}

function parseEnvelope(value: unknown, expectedCount: number): unknown[] {
  if (
    !plainObject(value) ||
    value["schemaVersion"] !== 1 ||
    !Array.isArray(value["records"]) ||
    value["records"].length !== expectedCount
  ) {
    throw new TypeError("Invalid rich-content runtime shard");
  }
  return value["records"];
}

function parseSentence(value: unknown): PublishedEnglishSentence {
  if (!plainObject(value) || value["schemaVersion"] !== 1) {
    throw new TypeError("Invalid published sentence");
  }
  const cefr =
    typeof value["cefr"] === "string" && value["cefr"].trim() !== ""
      ? value["cefr"].trim()
      : undefined;
  return {
    schemaVersion: 1,
    id: nonEmpty(value["id"], "sentence.id"),
    text: nonEmpty(value["text"], "sentence.text"),
    ...(cefr === undefined ? {} : { cefr }),
    ...(value["contexts"] === undefined ? {} : { contexts: stringArray(value["contexts"], "sentence.contexts") }),
    ...(value["register"] === undefined ? {} : { register: stringArray(value["register"], "sentence.register") }),
    ...(value["grammarIds"] === undefined ? {} : { grammarIds: stringArray(value["grammarIds"], "sentence.grammarIds") }),
    ...(value["lexicalIds"] === undefined ? {} : { lexicalIds: stringArray(value["lexicalIds"], "sentence.lexicalIds") }),
  };
}


function optionalStringArray(
  value: unknown,
  field: string,
): string[] | undefined {
  return value === undefined ? undefined : stringArray(value, field);
}

function parseGrammarTopic(value: unknown): PublishedGrammarTopic {
  if (!plainObject(value) || value["schemaVersion"] !== 1) {
    throw new TypeError("Invalid published grammar topic");
  }
  const rawConcept = value["concept"];
  const concept =
    rawConcept === undefined
      ? undefined
      : plainObject(rawConcept)
        ? {
            ...(typeof rawConcept["en"] === "string" &&
            rawConcept["en"].trim() !== ""
              ? { en: rawConcept["en"].normalize("NFC").trim() }
              : {}),
            ...(typeof rawConcept["vi"] === "string" &&
            rawConcept["vi"].trim() !== ""
              ? { vi: rawConcept["vi"].normalize("NFC").trim() }
              : {}),
          }
        : (() => {
            throw new TypeError("Invalid grammar concept");
          })();

  const rawForms = value["forms"];
  const forms =
    rawForms === undefined
      ? undefined
      : plainObject(rawForms)
        ? {
            ...(optionalStringArray(rawForms["positive"], "grammar.forms.positive") ===
            undefined
              ? {}
              : {
                  positive: optionalStringArray(
                    rawForms["positive"],
                    "grammar.forms.positive",
                  ),
                }),
            ...(optionalStringArray(rawForms["negative"], "grammar.forms.negative") ===
            undefined
              ? {}
              : {
                  negative: optionalStringArray(
                    rawForms["negative"],
                    "grammar.forms.negative",
                  ),
                }),
            ...(optionalStringArray(rawForms["question"], "grammar.forms.question") ===
            undefined
              ? {}
              : {
                  question: optionalStringArray(
                    rawForms["question"],
                    "grammar.forms.question",
                  ),
                }),
          }
        : (() => {
            throw new TypeError("Invalid grammar forms");
          })();

  return {
    schemaVersion: 1,
    id: nonEmpty(value["id"], "grammar.id"),
    cefr: nonEmpty(value["cefr"], "grammar.cefr"),
    title: nonEmpty(value["title"], "grammar.title"),
    objective: nonEmpty(value["objective"], "grammar.objective"),
    ...(concept === undefined || Object.keys(concept).length === 0
      ? {}
      : { concept }),
    ...(optionalStringArray(value["formulae"], "grammar.formulae") === undefined
      ? {}
      : { formulae: optionalStringArray(value["formulae"], "grammar.formulae") }),
    ...(optionalStringArray(value["whenToUse"], "grammar.whenToUse") === undefined
      ? {}
      : {
          whenToUse: optionalStringArray(
            value["whenToUse"],
            "grammar.whenToUse",
          ),
        }),
    ...(forms === undefined ? {} : { forms }),
    ...(optionalStringArray(value["variations"], "grammar.variations") ===
    undefined
      ? {}
      : {
          variations: optionalStringArray(
            value["variations"],
            "grammar.variations",
          ),
        }),
    ...(optionalStringArray(value["exampleIds"], "grammar.exampleIds") ===
    undefined
      ? {}
      : {
          exampleIds: optionalStringArray(
            value["exampleIds"],
            "grammar.exampleIds",
          ),
        }),
    ...(optionalStringArray(value["exerciseIds"], "grammar.exerciseIds") ===
    undefined
      ? {}
      : {
          exerciseIds: optionalStringArray(
            value["exerciseIds"],
            "grammar.exerciseIds",
          ),
        }),
  };
}

const EXERCISE_TYPES = new Set<PublishedEnglishExerciseType>([
  "cloze", "error-correction", "sentence-building", "translation",
  "transformation", "listening-typing", "contextual-usage",
  "collocation", "grammar-typing",
]);

function parseExercise(value: unknown): PublishedEnglishExercise {
  if (!plainObject(value) || value["schemaVersion"] !== 1) {
    throw new TypeError("Invalid published exercise");
  }
  const type = value["type"];
  if (typeof type !== "string" || !EXERCISE_TYPES.has(type as PublishedEnglishExerciseType)) {
    throw new TypeError("Invalid published exercise type");
  }
  const acceptedAnswers = stringArray(value["acceptedAnswers"], "exercise.acceptedAnswers");
  const targetIds = stringArray(value["targetIds"], "exercise.targetIds");
  if (acceptedAnswers.length === 0 || targetIds.length === 0) {
    throw new TypeError("Published exercise must have targets and accepted answers");
  }
  const cefr =
    typeof value["cefr"] === "string" && value["cefr"].trim() !== ""
      ? value["cefr"].trim()
      : undefined;
  const id = nonEmpty(value["id"], "exercise.id");
  const sourceSentenceIds = stringArray(
    value["sourceSentenceIds"] ?? [],
    "exercise.sourceSentenceIds",
  );
  const rawConfidence = value["targetConfidence"];
  const targetConfidence: EnglishTargetConfidence = hasVerifiedTargetAttribution({
    id,
    sourceSentenceIds,
    ...(typeof rawConfidence === "string" ? { targetConfidence: rawConfidence } : {}),
  })
    ? "verified"
    : "unverified-rotational";
  const gradingMode = value["gradingMode"];
  const normalization = parseNormalization(value["normalization"]);
  return {
    schemaVersion: 1,
    id,
    type: type as PublishedEnglishExerciseType,
    prompt: nonEmpty(value["prompt"], "exercise.prompt"),
    targetIds,
    acceptedAnswers,
    sourceSentenceIds,
    ...(cefr === undefined ? {} : { cefr }),
    targetConfidence,
    ...(gradingMode === "exact-normalized" ||
    gradingMode === "closed-choice" ||
    gradingMode === "guided-self-check"
      ? { gradingMode }
      : {}),
    ...(normalization === undefined ? {} : { normalization }),
  };
}

function parseNormalization(
  value: unknown,
): EnglishNormalizationOptions | undefined {
  if (!plainObject(value)) return undefined;
  const out: EnglishNormalizationOptions = {};
  for (const flag of [
    "caseSensitive",
    "punctuationOptional",
    "contractionsEquivalent",
  ] as const) {
    if (typeof value[flag] === "boolean") out[flag] = value[flag];
  }
  return Object.keys(out).length === 0 ? undefined : out;
}

function normalizeBaseUrl(value: string | undefined): string {
  const normalized = (value ?? DEFAULT_BASE_URL).replace(/\/+$/u, "");
  return normalized === "" ? DEFAULT_BASE_URL : normalized;
}

type ActivityIndexShard = {
  dataset: RuntimeDataset;
  shardId: string;
  path: string;
  count: number;
  matchedCount: number;
  byCefr: Record<string, number>;
};

type ActivityIndex = {
  contentVersion: string;
  activity: string;
  total: number;
  shards: ActivityIndexShard[];
};

type ByIdLocation = readonly [RuntimeDataset, string, number];
type ByIdBucket = { entries: Record<string, ByIdLocation> };

const RUNTIME_DATASETS = new Set<RuntimeDataset>([
  "sentences",
  "grammar",
  "phrases",
  "dictionary",
]);

function parseActivityIndex(value: unknown, activity: string): ActivityIndex | null {
  if (
    !plainObject(value) ||
    value["schemaVersion"] !== 1 ||
    value["activity"] !== activity ||
    !Array.isArray(value["shards"])
  ) {
    return null;
  }
  const shards: ActivityIndexShard[] = [];
  for (const raw of value["shards"]) {
    if (
      !plainObject(raw) ||
      typeof raw["dataset"] !== "string" ||
      !RUNTIME_DATASETS.has(raw["dataset"] as RuntimeDataset) ||
      typeof raw["shardId"] !== "string" ||
      typeof raw["path"] !== "string" ||
      !Number.isInteger(raw["count"]) ||
      !Number.isInteger(raw["matchedCount"])
    ) {
      return null;
    }
    const byCefr: Record<string, number> = {};
    if (plainObject(raw["byCefr"])) {
      for (const [level, count] of Object.entries(raw["byCefr"])) {
        if (Number.isInteger(count)) byCefr[level] = count as number;
      }
    }
    shards.push({
      dataset: raw["dataset"] as RuntimeDataset,
      shardId: raw["shardId"],
      path: raw["path"],
      count: raw["count"] as number,
      matchedCount: raw["matchedCount"] as number,
      byCefr,
    });
  }
  return {
    contentVersion:
      typeof value["contentVersion"] === "string" ? value["contentVersion"] : "",
    activity,
    total: Number.isInteger(value["total"]) ? (value["total"] as number) : 0,
    shards,
  };
}

function parseByIdBucket(value: unknown): ByIdBucket | null {
  if (!plainObject(value) || value["schemaVersion"] !== 1 || !plainObject(value["entries"])) {
    return null;
  }
  const entries: Record<string, ByIdLocation> = {};
  for (const [id, loc] of Object.entries(value["entries"])) {
    if (
      Array.isArray(loc) &&
      typeof loc[0] === "string" &&
      RUNTIME_DATASETS.has(loc[0] as RuntimeDataset) &&
      typeof loc[1] === "string" &&
      Number.isInteger(loc[2])
    ) {
      entries[id] = [loc[0] as RuntimeDataset, loc[1], loc[2] as number];
    }
  }
  return { entries };
}

class BoundedLruCache<V> {
  private readonly map = new Map<string, V>();
  private readonly limit: number;
  constructor(limit: number) {
    this.limit = limit;
  }
  get(key: string): V | undefined {
    const value = this.map.get(key);
    if (value === undefined) return undefined;
    this.map.delete(key);
    this.map.set(key, value);
    return value;
  }
  set(key: string, value: V): void {
    this.map.delete(key);
    this.map.set(key, value);
    while (this.map.size > this.limit) {
      const oldest = this.map.keys().next().value;
      if (oldest === undefined) break;
      this.map.delete(oldest);
    }
  }
  delete(key: string): void {
    this.map.delete(key);
  }
  get size(): number {
    return this.map.size;
  }
}

async function mapBounded<T, R>(
  items: readonly T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array<R>(items.length);
  let cursor = 0;
  const lanes = Array.from(
    { length: Math.max(1, Math.min(limit, items.length)) },
    async () => {
      while (cursor < items.length) {
        const index = cursor++;
        results[index] = await worker(items[index] as T, index);
      }
    },
  );
  await Promise.all(lanes);
  return results;
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    const a = out[i] as T;
    out[i] = out[j] as T;
    out[j] = a;
  }
  return out;
}

async function sha256Hex(text: string): Promise<string | null> {
  const subtle = globalThis.crypto?.subtle;
  if (subtle === undefined) return null;
  const digest = await subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

export function createRichEnglishContentClient(
  options: RichContentClientOptions = {},
): RichEnglishContentClient {
  const fetcher = options.fetcher ?? fetch;
  const base = normalizeBaseUrl(options.baseUrl);
  const maxConcurrency = Math.max(1, Math.floor(options.maxConcurrency ?? 4));
  const verifyIntegrity = options.verifyIntegrity !== false;
  const random = mulberry32(
    options.seed ?? Math.floor(Math.random() * 0xffffffff),
  );

  let pinnedContentVersion: string | null =
    options.pinnedContentVersion === undefined ||
    options.pinnedContentVersion === ""
      ? null
      : options.pinnedContentVersion;
  const manifestCache = new Map<RuntimeDataset, Promise<RuntimeManifest>>();
  const shardCache = new BoundedLruCache<Promise<unknown[]>>(
    Math.max(1, Math.floor(options.maxCachedShards ?? 24)),
  );
  const bucketCache = new BoundedLruCache<Promise<ByIdBucket | null>>(
    Math.max(1, Math.floor(options.maxCachedBuckets ?? 32)),
  );
  const activityIndexCache = new Map<string, Promise<ActivityIndex | null>>();

  function assertPinnedVersion(version: string, label: string): void {
    if (version === "") return;
    if (pinnedContentVersion === null) {
      pinnedContentVersion = version;
      return;
    }
    if (version !== pinnedContentVersion) {
      throw new TypeError(
        `English contentVersion drift on ${label}: pinned ${pinnedContentVersion}, got ${version}`,
      );
    }
  }

  async function request(relative: string): Promise<RichContentResponse> {
    const response = await fetcher(
      `${base}/${relative.replace(/^\/+/u, "")}`,
      { cache: "no-store" },
    );
    if (!response.ok) {
      throw new Error(
        `English content request failed: ${response.status} ${relative}`,
      );
    }
    return response;
  }

  async function getJson(relative: string): Promise<unknown> {
    return (await request(relative)).json();
  }

  async function getShardJson(
    relative: string,
    shard: RuntimeShard,
  ): Promise<unknown> {
    const response = await request(relative);
    const canVerify =
      verifyIntegrity &&
      typeof response.text === "function" &&
      (shard.bytes !== undefined || shard.sha256 !== undefined);
    if (!canVerify) return response.json();
    const text = await (response.text as () => Promise<string>)();
    if (
      shard.bytes !== undefined &&
      new TextEncoder().encode(text).byteLength !== shard.bytes
    ) {
      throw new TypeError(`English shard size mismatch: ${relative}`);
    }
    if (shard.sha256 !== undefined) {
      const actual = await sha256Hex(text);
      if (actual !== null && actual !== shard.sha256) {
        throw new TypeError(`English shard digest mismatch: ${relative}`);
      }
    }
    return JSON.parse(text) as unknown;
  }

  /** Optional static index: returns null when the parent has not published it. */
  async function getOptionalIndex(relative: string): Promise<unknown | null> {
    try {
      const value = await getJson(relative);
      if (!plainObject(value) || value["schemaVersion"] !== 1) return null;
      if (typeof value["contentVersion"] === "string") {
        assertPinnedVersion(value["contentVersion"], relative);
      }
      return value;
    } catch (error) {
      if (
        error instanceof TypeError &&
        error.message.includes("contentVersion drift")
      ) {
        throw error;
      }
      return null;
    }
  }

  async function loadManifest(dataset: RuntimeDataset): Promise<RuntimeManifest> {
    let pending = manifestCache.get(dataset);
    if (pending === undefined) {
      pending = getJson(`${dataset}/manifest.json`).then((value) => {
        const manifest = parseManifest(value, dataset);
        assertPinnedVersion(manifest.contentVersion, `${dataset}/manifest.json`);
        return manifest;
      });
      manifestCache.set(dataset, pending);
    }
    try {
      return await pending;
    } catch (error) {
      if (manifestCache.get(dataset) === pending) manifestCache.delete(dataset);
      throw error;
    }
  }

  async function loadShard(dataset: RuntimeDataset, shard: RuntimeShard): Promise<unknown[]> {
    const key = `${dataset}:${shard.path}`;
    let pending = shardCache.get(key);
    if (pending === undefined) {
      pending = getShardJson(`${dataset}/${shard.path}`, shard).then((value) =>
        parseEnvelope(value, shard.count),
      );
      shardCache.set(key, pending);
    }
    try {
      return await pending;
    } catch (error) {
      shardCache.delete(key);
      throw error;
    }
  }

  async function loadShardByPath(dataset: RuntimeDataset, path: string): Promise<unknown[]> {
    const manifest = await loadManifest(dataset);
    const shard = manifest.shards.find((candidate) => candidate.path === path);
    if (shard === undefined) {
      throw new TypeError(`Unknown ${dataset} shard ${path}`);
    }
    return loadShard(dataset, shard);
  }

  async function loadActivityIndex(activity: string): Promise<ActivityIndex | null> {
    let pending = activityIndexCache.get(activity);
    if (pending === undefined) {
      pending = getOptionalIndex(`indexes/activities/${activity}.json`).then(
        (value) => (value === null ? null : parseActivityIndex(value, activity)),
      );
      activityIndexCache.set(activity, pending);
    }
    const index = await pending;
    if (index === null) activityIndexCache.delete(activity);
    return index;
  }

  async function loadBucket(hex: string): Promise<ByIdBucket | null> {
    const key = `by-id:${hex}`;
    let pending = bucketCache.get(key);
    if (pending === undefined) {
      pending = getOptionalIndex(`indexes/by-id/${hex}.json`).then((value) =>
        value === null ? null : parseByIdBucket(value),
      );
      bucketCache.set(key, pending);
    }
    const bucket = await pending;
    if (bucket === null) bucketCache.delete(key);
    return bucket;
  }

  async function loadByPrefix(dataset: RuntimeDataset, prefix: string): Promise<unknown[]> {
    const manifest = await loadManifest(dataset);
    const shards = manifest.shards.filter((shard) => shard.id.startsWith(prefix));
    const groups = await mapBounded(shards, maxConcurrency, async (shard) =>
      loadShard(dataset, shard),
    );
    return groups.flat();
  }

  async function loadSentences(): Promise<PublishedEnglishSentence[]> {
    return (await loadByPrefix("sentences", "examples-")).map(parseSentence);
  }

  async function loadExercises(
    types?: readonly PublishedEnglishExerciseType[],
  ): Promise<PublishedEnglishExercise[]> {
    const exercises = (await loadByPrefix("sentences", "exercises-")).map(parseExercise);
    if (types === undefined) return exercises;
    const wanted = new Set(types);
    return exercises.filter((exercise) => wanted.has(exercise.type));
  }

  async function loadGrammarTopics(): Promise<PublishedGrammarTopic[]> {
    return (await loadByPrefix("grammar", "topics-")).map(parseGrammarTopic);
  }

  function matchesCefr(exercise: PublishedEnglishExercise, cefr: string | undefined): boolean {
    return cefr === undefined || exercise.cefr === undefined || exercise.cefr === cefr;
  }

  /**
   * Bounded exercise loader: reads the published activity index, picks the
   * shards that actually contain records for the CEFR level, loads them with
   * bounded concurrency and stops as soon as `limit` records are collected.
   * Falls back to an early-exit sequential manifest scan when no index exists.
   */
  async function loadExercisesByActivity(
    type: PublishedEnglishExerciseType,
    cefr: string | undefined,
    limit: number,
  ): Promise<PublishedEnglishExercise[]> {
    const index = await loadActivityIndex(type);
    const collected: PublishedEnglishExercise[] = [];

    if (index !== null) {
      const candidates = index.shards.filter((shard) =>
        shard.dataset === "sentences" &&
        (cefr === undefined ? shard.matchedCount > 0 : (shard.byCefr[cefr] ?? 0) > 0),
      );
      const order = shuffled(candidates, random);
      for (let offset = 0; offset < order.length && collected.length < limit; offset += maxConcurrency) {
        const batch = order.slice(offset, offset + maxConcurrency);
        const groups = await mapBounded(batch, maxConcurrency, async (shard) =>
          loadShardByPath(shard.dataset, shard.path),
        );
        for (const records of groups) {
          for (const raw of records) {
            if (!plainObject(raw) || raw["type"] !== type) continue;
            const exercise = parseExercise(raw);
            if (matchesCefr(exercise, cefr)) collected.push(exercise);
          }
        }
      }
      return shuffled(collected, random).slice(0, limit);
    }

    const manifest = await loadManifest("sentences");
    for (const shard of manifest.shards) {
      if (!shard.id.startsWith("exercises-")) continue;
      for (const raw of await loadShard("sentences", shard)) {
        if (!plainObject(raw) || raw["type"] !== type) continue;
        const exercise = parseExercise(raw);
        if (matchesCefr(exercise, cefr)) collected.push(exercise);
        if (collected.length >= limit) return collected;
      }
    }
    return collected;
  }

  /** O(1) id -> record resolution through the 256-bucket by-id index. */
  async function resolveSentencesByIds(
    ids: readonly string[],
  ): Promise<Map<string, PublishedEnglishSentence>> {
    const unique = [...new Set(ids.map((id) => id.trim()).filter(Boolean))];
    const resolved = new Map<string, PublishedEnglishSentence>();
    if (unique.length === 0) return resolved;

    const hexes = [...new Set(unique.map(indexBucketHex))];
    const buckets = await mapBounded(hexes, maxConcurrency, loadBucket);
    const bucketByHex = new Map(hexes.map((hex, i) => [hex, buckets[i] ?? null]));

    if (buckets.every((bucket) => bucket === null)) {
      // No published index: sequential early-exit scan of example shards.
      const wanted = new Set(unique);
      const manifest = await loadManifest("sentences");
      for (const shard of manifest.shards) {
        if (!shard.id.startsWith("examples-") || wanted.size === 0) continue;
        for (const raw of await loadShard("sentences", shard)) {
          const id = plainObject(raw) ? raw["id"] : undefined;
          if (typeof id !== "string" || !wanted.has(id)) continue;
          resolved.set(id, parseSentence(raw));
          wanted.delete(id);
        }
      }
      return resolved;
    }

    const byShard = new Map<string, Array<{ id: string; index: number }>>();
    for (const id of unique) {
      const loc = bucketByHex.get(indexBucketHex(id))?.entries[id];
      if (loc?.[0] !== "sentences") continue;
      const list = byShard.get(loc[1]) ?? [];
      list.push({ id, index: loc[2] });
      byShard.set(loc[1], list);
    }
    const paths = [...byShard.keys()];
    const shards = await mapBounded(paths, maxConcurrency, async (path) =>
      loadShardByPath("sentences", path),
    );
    paths.forEach((path, i) => {
      const records = shards[i] ?? [];
      for (const { id, index } of byShard.get(path) ?? []) {
        const direct = records[index];
        const raw =
          plainObject(direct) && direct["id"] === id
            ? direct
            : records.find((record) => plainObject(record) && record["id"] === id);
        if (raw !== undefined) resolved.set(id, parseSentence(raw));
      }
    });
    return resolved;
  }

  async function loadPublishedPracticeExercises(
    types: readonly PublishedEnglishExerciseType[],
    cefr?: string,
    maxExercises = 20,
  ): Promise<PublishedEnglishExercise[]> {
    const limit = Math.min(40, Math.max(1, Math.floor(maxExercises)));
    const groups = await mapBounded([...new Set(types)], 1, async (type) =>
      loadExercisesByActivity(type, cefr, limit),
    );
    return groups.flat().slice(0, limit);
  }

  async function loadPublishedGrammarLessons(
    cefr?: string,
    maxTopics = 20,
  ): Promise<PublishedGrammarTopic[]> {
    const limit = Math.min(40, Math.max(1, Math.floor(maxTopics)));
    return (await loadGrammarTopics())
      .filter((topic) => cefr === undefined || topic.cefr === cefr)
      .slice(0, limit);
  }

  async function loadPublishedContextClozeExercises(
    cefr: string,
    maxExercises: number,
  ): Promise<RichContextClozeExercise[]> {
    const limit = Math.min(40, Math.max(1, Math.floor(maxExercises)));
    const exercises = await loadExercisesByActivity("cloze", cefr, limit);
    const sentenceById = await resolveSentencesByIds(
      exercises.flatMap((exercise) => exercise.sourceSentenceIds.slice(0, 1)),
    );
    return exercises.map((exercise): RichContextClozeExercise => {
      const sourceId = exercise.sourceSentenceIds[0];
      const sentence = sourceId === undefined ? undefined : sentenceById.get(sourceId);
      const verified = exercise.targetConfidence === "verified";
      const grammarId = verified
        ? exercise.targetIds.find((id) => id.startsWith("gr."))
        : undefined;
      const entityType: RichContextClozeExercise["entityType"] =
        grammarId !== undefined ? "grammar" : verified ? "vocabulary" : "sentence";
      const entityId =
        grammarId ??
        (verified ? exercise.targetIds[0] : sourceId) ??
        exercise.id;
      return {
        version: 1,
        id: exercise.id,
        passageId: sentence?.id ?? exercise.id,
        level: 0,
        cefr: exercise.cefr ?? sentence?.cefr ?? cefr,
        topic: grammarId ?? "Published English content",
        sentence: sentence?.text ?? exercise.prompt,
        maskedSentence: exercise.prompt,
        target: exercise.acceptedAnswers[0] as string,
        acceptedAnswers: exercise.acceptedAnswers,
        entityType,
        entityId,
        ...(grammarId === undefined ? {} : { grammarId }),
        targetConfidence: exercise.targetConfidence,
        ...(exercise.gradingMode === undefined ? {} : { gradingMode: exercise.gradingMode }),
        ...(exercise.normalization === undefined ? {} : { normalization: exercise.normalization }),
      };
    });
  }

  async function loadPublishedSentenceBuilderExercise(
    cefr?: string,
  ): Promise<SentenceBuilderExercise | null> {
    const exercise =
      (await loadExercisesByActivity("sentence-building", cefr, 1))[0] ?? null;
    if (exercise === null) return null;
    const grammarId =
      exercise.targetConfidence === "verified"
        ? exercise.targetIds.find((id) => id.startsWith("gr."))
        : undefined;
    return {
      version: 1,
      sentenceId: exercise.sourceSentenceIds[0] ?? exercise.id,
      ...(grammarId === undefined ? {} : { grammarId }),
      prompt: exercise.prompt,
      acceptedAnswers: exercise.acceptedAnswers,
      difficulty: "normal",
    };
  }

  return {
    loadSentences,
    loadExercises,
    loadGrammarTopics,
    loadPublishedPracticeExercises,
    loadPublishedGrammarLessons,
    loadPublishedContextClozeExercises,
    loadPublishedSentenceBuilderExercise,
    resolveSentencesByIds,
    getPinnedContentVersion: () => pinnedContentVersion,
  };
}

const defaultClient = createRichEnglishContentClient();

export async function loadPublishedContextClozeExercises(
  cefr: string,
  maxExercises: number,
): Promise<RichContextClozeExercise[]> {
  return await defaultClient.loadPublishedContextClozeExercises(
    cefr,
    maxExercises,
  );
}

export async function loadPublishedSentenceBuilderExercise(
  cefr?: string,
): Promise<SentenceBuilderExercise | null> {
  return await defaultClient.loadPublishedSentenceBuilderExercise(cefr);
}

export async function loadPublishedPracticeExercises(
  types: readonly PublishedEnglishExerciseType[],
  cefr?: string,
  maxExercises = 20,
): Promise<PublishedEnglishExercise[]> {
  return await defaultClient.loadPublishedPracticeExercises(
    types,
    cefr,
    maxExercises,
  );
}

export async function loadPublishedGrammarLessons(
  cefr?: string,
  maxTopics = 20,
): Promise<PublishedGrammarTopic[]> {
  return await defaultClient.loadPublishedGrammarLessons(cefr, maxTopics);
}
