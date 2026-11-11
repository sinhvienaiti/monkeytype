import { describe, expect, it, vi } from "vitest";
import {
  createRichEnglishContentClient,
  type RichContentFetcher,
} from "../../src/ts/learning/rich-content";

function response(value: unknown): Awaited<ReturnType<RichContentFetcher>> {
  return {
    ok: true,
    status: 200,
    json: async (): Promise<unknown> => value,
  };
}

function missing(): Awaited<ReturnType<RichContentFetcher>> {
  return {
    ok: false,
    status: 404,
    json: async (): Promise<unknown> => ({}),
  };
}

const sentenceManifest = {
  schemaVersion: 1,
  contentVersion: "2026.10.0",
  dataset: "sentences",
  count: 2,
  shards: [
    { id: "examples-000", path: "examples/000.json", count: 1 },
    { id: "exercises-000", path: "exercises/000.json", count: 1 },
  ],
};
const exampleShard = {
  schemaVersion: 1,
  records: [{
    schemaVersion: 1,
    id: "sent.00000001",
    text: "She takes the bus every morning.",
    cefr: "A1",
    grammarIds: ["gr.a1.present-simple-routines"],
  }],
};
const exerciseShard = {
  schemaVersion: 1,
  records: [{
    schemaVersion: 1,
    id: "ex.cloze.00000001",
    type: "cloze",
    prompt: "She ___ the bus every morning.",
    targetIds: ["gr.a1.present-simple-routines"],
    acceptedAnswers: ["takes"],
    sourceSentenceIds: ["sent.00000001"],
    cefr: "A1",
  }],
};

describe("Rich English content adapter", () => {
  it("falls back to an early-exit manifest scan when no index is published", async () => {
    const fetcher = vi.fn(async (input: string) => {
      if (input.includes("/indexes/")) return missing();
      if (input.endsWith("/sentences/manifest.json")) return response(sentenceManifest);
      if (input.endsWith("/sentences/examples/000.json")) return response(exampleShard);
      if (input.endsWith("/sentences/exercises/000.json")) return response(exerciseShard);
      throw new Error(`Unexpected request: ${input}`);
    });

    const client = createRichEnglishContentClient({ fetcher });
    const exercises = await client.loadPublishedContextClozeExercises("A1", 8);

    expect(exercises).toHaveLength(1);
    expect(exercises[0]).toMatchObject({
      id: "ex.cloze.00000001",
      sentence: "She takes the bus every morning.",
      target: "takes",
      entityType: "grammar",
      entityId: "gr.a1.present-simple-routines",
      targetConfidence: "verified",
    });
    const urls = fetcher.mock.calls.map(([input]) => input);
    expect(urls.filter((url) => !url.includes("/indexes/"))).toHaveLength(3);
    expect(client.getPinnedContentVersion()).toBe("2026.10.0");
  });

  it("uses the activity index and by-id buckets instead of crawling every shard", async () => {
    const fetcher = vi.fn(async (input: string) => {
      if (input.endsWith("/indexes/activities/cloze.json")) {
        return response({
          schemaVersion: 1,
          contentVersion: "2026.10.0",
          activity: "cloze",
          total: 2,
          byCefr: { A1: 1, B2: 1 },
          shards: [
            {
              dataset: "sentences",
              shardId: "exercises-007",
              path: "exercises/007.json",
              count: 1,
              matchedCount: 1,
              byCefr: { A1: 1 },
            },
            {
              dataset: "sentences",
              shardId: "exercises-009",
              path: "exercises/009.json",
              count: 1,
              matchedCount: 1,
              byCefr: { B2: 1 },
            },
          ],
        });
      }
      if (input.endsWith("/indexes/by-id/5c.json")) {
        return response({
          schemaVersion: 1,
          contentVersion: "2026.10.0",
          bucket: "5c",
          entries: { "sent.tatoeba.42": ["sentences", "examples/003.json", 0] },
        });
      }
      if (input.endsWith("/sentences/manifest.json")) {
        return response({
          schemaVersion: 1,
          contentVersion: "2026.10.0",
          dataset: "sentences",
          count: 4,
          shards: [
            { id: "examples-003", path: "examples/003.json", count: 1 },
            { id: "exercises-000", path: "exercises/000.json", count: 1 },
            { id: "exercises-007", path: "exercises/007.json", count: 1 },
            { id: "exercises-009", path: "exercises/009.json", count: 1 },
          ],
        });
      }
      if (input.endsWith("/sentences/exercises/007.json")) {
        return response({
          schemaVersion: 1,
          records: [{
            schemaVersion: 1,
            id: "ex.cloze.e11.01.456",
            type: "cloze",
            prompt: "Japan is in ___.",
            targetIds: ["gr.b1.relative-whose"],
            acceptedAnswers: ["Asia"],
            sourceSentenceIds: ["sent.tatoeba.42"],
            cefr: "A1",
          }],
        });
      }
      if (input.endsWith("/sentences/examples/003.json")) {
        return response({
          schemaVersion: 1,
          records: [{ schemaVersion: 1, id: "sent.tatoeba.42", text: "Japan is in Asia.", cefr: "A1" }],
        });
      }
      throw new Error(`Unexpected request: ${input}`);
    });

    const client = createRichEnglishContentClient({ fetcher, seed: 7 });
    const exercises = await client.loadPublishedContextClozeExercises("A1", 8);

    expect(exercises).toHaveLength(1);
    expect(exercises[0]).toMatchObject({
      id: "ex.cloze.e11.01.456",
      sentence: "Japan is in Asia.",
      // Rotational E11 gr.* assignment must not become a grammar entity.
      entityType: "sentence",
      entityId: "sent.tatoeba.42",
      targetConfidence: "unverified-rotational",
    });
    expect(exercises[0]?.grammarId).toBeUndefined();
    const urls = fetcher.mock.calls.map(([input]) => input);
    expect(urls.some((url) => url.endsWith("/exercises/000.json"))).toBe(false);
    expect(urls.some((url) => url.endsWith("/exercises/009.json"))).toBe(false);
  });

  it("pins one contentVersion per session and rejects drift", async () => {
    const fetcher = vi.fn(async (input: string) => {
      if (input.endsWith("/indexes/activities/translation.json")) {
        return response({
          schemaVersion: 1,
          contentVersion: "2026.11.0",
          activity: "translation",
          total: 0,
          shards: [],
        });
      }
      if (input.endsWith("/sentences/manifest.json")) return response(sentenceManifest);
      return missing();
    });
    const client = createRichEnglishContentClient({ fetcher });
    await expect(client.loadPublishedPracticeExercises(["translation"], "A1", 5)).resolves.toEqual([]);
    await expect(client.loadPublishedContextClozeExercises("A1", 8)).rejects.toThrow(
      /contentVersion drift/u,
    );
  });

  it("verifies shard bytes and sha256 from the manifest when text() is available", async () => {
    const shardText = JSON.stringify(exerciseShard);
    const bytes = new TextEncoder().encode(shardText).byteLength;
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(shardText));
    const sha256 = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
    const manifest = (hash: string): Record<string, unknown> => ({
      schemaVersion: 1,
      contentVersion: "2026.10.0",
      dataset: "sentences",
      count: 1,
      shards: [{ id: "exercises-000", path: "exercises/000.json", count: 1, bytes, sha256: hash }],
    });
    const fetcherFor = (hash: string): RichContentFetcher =>
      vi.fn(async (input: string): Promise<Awaited<ReturnType<RichContentFetcher>>> => {
        if (input.includes("/indexes/")) return missing();
        if (input.endsWith("/sentences/manifest.json")) return response(manifest(hash));
        return {
          ok: true,
          status: 200,
          json: async (): Promise<unknown> => exerciseShard,
          text: async (): Promise<string> => shardText,
        };
      });

    const good = createRichEnglishContentClient({ fetcher: fetcherFor(sha256) });
    await expect(good.loadPublishedSentenceBuilderExercise()).resolves.toBeNull();

    const bad = createRichEnglishContentClient({ fetcher: fetcherFor("0".repeat(64)) });
    await expect(bad.loadPublishedPracticeExercises(["cloze"], undefined, 1)).rejects.toThrow(
      /digest mismatch/u,
    );
  });

  it("converts published sentence-building records", async () => {
    const fetcher = vi.fn(async (input: string) => {
      if (input.includes("/indexes/")) return missing();
      if (input.endsWith("/sentences/manifest.json")) {
        return response({
          schemaVersion: 1,
          contentVersion: "2026.10.0",
          dataset: "sentences",
          count: 1,
          shards: [{ id: "exercises-000", path: "exercises/000.json", count: 1 }],
        });
      }
      return response({
        schemaVersion: 1,
        records: [{
          schemaVersion: 1,
          id: "ex.building.00000001",
          type: "sentence-building",
          prompt: "Build the sentence.",
          targetIds: ["gr.a1.basic-word-order"],
          acceptedAnswers: ["I work at home."],
          sourceSentenceIds: ["sent.00000009"],
          cefr: "A1",
        }],
      });
    });
    const client = createRichEnglishContentClient({ fetcher });
    await expect(client.loadPublishedSentenceBuilderExercise()).resolves.toMatchObject({
      sentenceId: "sent.00000009",
      grammarId: "gr.a1.basic-word-order",
      acceptedAnswers: ["I work at home."],
      difficulty: "normal",
    });
  });

  it("returns empty data for an empty published manifest", async () => {
    const fetcher = vi.fn(async (input: string) =>
      input.includes("/indexes/")
        ? missing()
        : response({
            schemaVersion: 1,
            contentVersion: "2026.10.0",
            dataset: "sentences",
            count: 0,
            shards: [],
          }),
    );
    const client = createRichEnglishContentClient({ fetcher });
    await expect(client.loadPublishedContextClozeExercises("A1", 8)).resolves.toEqual([]);
    await expect(client.loadPublishedSentenceBuilderExercise()).resolves.toBeNull();
  });
});
