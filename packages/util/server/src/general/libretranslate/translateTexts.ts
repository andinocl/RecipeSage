import * as Sentry from "@sentry/node";
import { config } from "../config";
import { metrics } from "../metrics";

const MAX_BATCH_SIZE = 50;
const REQUEST_TIMEOUT_MS = 30_000;

export class TranslationUnavailableError extends Error {
  constructor(message = "Recipe translation is not configured") {
    super(message);
    this.name = "TranslationUnavailableError";
  }
}

/**
 * Translates an array of strings via a self-hosted LibreTranslate instance
 * (https://github.com/LibreTranslate/LibreTranslate), preserving input order
 * so callers can map results back to their source fields/lines positionally.
 *
 * Blank/whitespace-only entries are passed through unchanged rather than
 * sent to LibreTranslate, since empty translation requests are wasted calls
 * (and some LibreTranslate versions error on them).
 */
export const translateTexts = async (
  texts: string[],
  targetLang: string,
): Promise<string[]> => {
  if (!config.translate.libretranslateUrl) {
    throw new TranslationUnavailableError();
  }
  if (texts.length === 0) return [];

  const url = new URL(
    "translate",
    config.translate.libretranslateUrl,
  ).toString();

  const batches: string[][] = [];
  for (let i = 0; i < texts.length; i += MAX_BATCH_SIZE) {
    batches.push(texts.slice(i, i + MAX_BATCH_SIZE));
  }

  try {
    const results: string[] = [];
    for (const batch of batches) {
      const translatableIndices = batch
        .map((text, idx) => (text.trim() ? idx : -1))
        .filter((idx) => idx !== -1);

      const batchResult = [...batch];
      if (translatableIndices.length > 0) {
        const response = await fetch(url, {
          method: "POST",
          headers: {
            "content-type": "application/json",
          },
          body: JSON.stringify({
            q: translatableIndices.map((idx) => batch[idx]),
            source: "auto",
            target: targetLang,
            format: "text",
          }),
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });

        if (!response.ok) {
          throw new Error(
            `LibreTranslate request failed with status ${response.status}: ${await response.text()}`,
          );
        }

        const json = (await response.json()) as {
          translatedText: string | string[];
        };
        const translated = Array.isArray(json.translatedText)
          ? json.translatedText
          : [json.translatedText];

        translatableIndices.forEach((idx, i) => {
          batchResult[idx] = translated[i] ?? batch[idx];
        });
      }

      results.push(...batchResult);
    }

    metrics.recipeTranslated.inc({
      target_lang: targetLang,
      engine: "libretranslate",
    });

    return results;
  } catch (e) {
    metrics.recipeTranslationFailed.inc({
      target_lang: targetLang,
      engine: "libretranslate",
    });
    Sentry.captureException(e);
    throw e;
  }
};
