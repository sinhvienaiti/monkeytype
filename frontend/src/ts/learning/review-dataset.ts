import { setConfig } from "../config/setters";
import { restartTestEvent } from "../events/test";
import * as CustomText from "../test/custom-text";
import { setSettings, getSettings } from "../custom/en-vn-translation/store";
import {
  ENGLISH_ACTIVITY_ERROR_MESSAGE,
  ENGLISH_ACTIVITY_READY_MESSAGE,
  parseEnglishActivityDataset,
  setActiveEnglishActivityDataset,
  type EnglishActivityDataset,
} from "./english-activity";
import {
  parseSmartReviewDataset,
  prepareSmartReviewItems,
  type SmartReviewDataset,
  type SmartReviewPreparedItem,
} from "./smart-review";

export const MONKEY_REVIEW_DATASET_MESSAGE =
  "typing-game:learning:v1:review-dataset";
export const MONKEY_REVIEW_READY_MESSAGE =
  "typing-game:learning:v1:review-ready";
export const MONKEY_REVIEW_ERROR_MESSAGE =
  "typing-game:learning:v1:review-error";

const PARENT_ORIGIN = "https://typing-game.local";

export type MonkeyReviewDataset = SmartReviewDataset;

let activeDataset: SmartReviewDataset | null = null;
let activeItems: SmartReviewPreparedItem[] = [];

function plainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function parseMonkeyReviewDataset(
  value: unknown,
): MonkeyReviewDataset | null {
  return parseSmartReviewDataset(value);
}

export function getActiveMonkeyReviewDataset(): SmartReviewDataset | null {
  return activeDataset;
}

export function getActiveMonkeyReviewItems(): readonly SmartReviewPreparedItem[] {
  return activeItems;
}

export async function applyMonkeyReviewDataset(
  dataset: MonkeyReviewDataset,
): Promise<{ items: number; vocabularyItems: number }> {
  const preparedItems = await prepareSmartReviewItems(dataset);

  // Keep Monkeytype's test engine in a valid Custom state while the dedicated
  // Smart Review panel owns the actual interaction. The parent remains the
  // only source of item selection, ordering, mastery and review priority.
  CustomText.setMode("repeat");
  CustomText.setPipeDelimiter(false);
  CustomText.setText(["review"]);
  CustomText.setLimitMode("word");
  CustomText.setLimitValue(1);

  const current = getSettings();
  setSettings({
    ...current,
    enabled: true,
    learningMode: "smart-review",
    recallModeEnabled: false,
    dictionarySource: "review",
  });

  activeDataset = dataset;
  activeItems = preparedItems;

  setConfig("mode", "custom");
  restartTestEvent.dispatch();

  return {
    items: preparedItems.length,
    vocabularyItems: preparedItems.filter(
      (item) => item.source.entityType === "vocabulary",
    ).length,
  };
}

export function clearActiveMonkeyReview(): void {
  activeDataset = null;
  activeItems = [];
}

/**
 * Portal `/english` activity dataset: Monkeytype grades the parent-selected
 * records in the rich practice panel (`english-activity` learning mode).
 */
export function applyEnglishActivityDataset(
  dataset: EnglishActivityDataset,
): { items: number; activity: string; requestId: string } {
  const items = setActiveEnglishActivityDataset(dataset);

  CustomText.setMode("repeat");
  CustomText.setPipeDelimiter(false);
  CustomText.setText(["english"]);
  CustomText.setLimitMode("word");
  CustomText.setLimitValue(1);

  const current = getSettings();
  setSettings({
    ...current,
    enabled: true,
    learningMode: "english-activity",
    recallModeEnabled: false,
  });

  setConfig("mode", "custom");
  restartTestEvent.dispatch();

  return {
    items: items.length,
    activity: dataset.activity,
    requestId: dataset.requestId,
  };
}

export function clearActiveEnglishActivity(): void {
  setActiveEnglishActivityDataset(null);
}

function postParent(message: unknown): void {
  if (window.parent === window) return;
  window.parent.postMessage(message, PARENT_ORIGIN);
}

/** Returns true when the message was an English activity dataset (handled or rejected). */
function handleEnglishActivityMessage(data: unknown): boolean {
  if (!plainObject(data) || data["type"] !== "typing-game:english-content:v1:activity-dataset") {
    return false;
  }
  const requestId =
    typeof data["requestId"] === "string" ? data["requestId"].slice(0, 100) : "invalid";
  try {
    const dataset = parseEnglishActivityDataset(data);
    if (dataset === null) return false;
    const result = applyEnglishActivityDataset(dataset);
    postParent({ type: ENGLISH_ACTIVITY_READY_MESSAGE, requestId, result });
  } catch (error) {
    clearActiveEnglishActivity();
    postParent({
      type: ENGLISH_ACTIVITY_ERROR_MESSAGE,
      requestId,
      message:
        error instanceof Error ? error.message : "Invalid English activity dataset",
    });
  }
  return true;
}

if (typeof window !== "undefined") {
  window.addEventListener("message", (event: MessageEvent<unknown>) => {
    if (event.source !== window.parent || event.origin !== PARENT_ORIGIN) return;

    if (handleEnglishActivityMessage(event.data)) return;

    let dataset: MonkeyReviewDataset | null;
    try {
      dataset = parseMonkeyReviewDataset(event.data);
    } catch (error) {
      const requestId =
        plainObject(event.data) && typeof event.data["requestId"] === "string"
          ? event.data["requestId"].slice(0, 100)
          : "invalid";
      postParent({
        type: MONKEY_REVIEW_ERROR_MESSAGE,
        requestId,
        message:
          error instanceof Error ? error.message : "Invalid review dataset",
      });
      return;
    }

    if (dataset === null) return;

    void applyMonkeyReviewDataset(dataset)
      .then((result) => {
        postParent({
          type: MONKEY_REVIEW_READY_MESSAGE,
          requestId: dataset.requestId,
          result,
        });
      })
      .catch((error: unknown) => {
        clearActiveMonkeyReview();
        postParent({
          type: MONKEY_REVIEW_ERROR_MESSAGE,
          requestId: dataset.requestId,
          message:
            error instanceof Error ? error.message : "Review dataset failed",
        });
      });
  });
}
