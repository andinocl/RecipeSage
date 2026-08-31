import { z } from "zod";
import { generateText, Output } from "ai";
import { aiProvider } from "./vercel";
import { config } from "../general/config";
import { withLLMRetryOptional } from "./withLLMRetryOptional";
import { aiStructuredModel } from "./aiStructuredModel";
import { metrics } from "../general/metrics";

const LANGUAGE_NAMES: Record<string, string> = {
  en: "English",
  es: "Spanish",
};

const translationOutputSchema = z.object({
  translations: z
    .array(z.string())
    .describe(
      "Translated strings, in the exact same order as the input array, one per input entry",
    ),
});

const translationModelSchema = aiStructuredModel(translationOutputSchema);

/**
 * Translates an array of strings via the configured AI provider
 * (AI_MODEL_TRANSLATE), preserving input order so callers can map results
 * back to their source fields/lines positionally.
 */
export const translateTexts = async (
  texts: string[],
  targetLang: string,
): Promise<string[]> => {
  if (texts.length === 0) return [];

  const targetLanguageName = LANGUAGE_NAMES[targetLang] ?? targetLang;
  const engine = `ai:${config.ai.model.translate}`;

  try {
    const llmResponse = await withLLMRetryOptional(
      "translate_recipe_fields",
      async (temperature) => {
        const response = await generateText({
          system: `You are a precise translation utility for recipe content. Translate each string in the provided JSON array into ${targetLanguageName}. Return exactly one translated string per input string, at the same index, in the same order -- never add, remove, merge, or split entries. Preserve numbers, quantities, unit abbreviations, and formatting exactly as they appear where translating them would be ambiguous or lose meaning. If an input string is empty, return an empty string for it.`,
          model: aiProvider(config.ai.model.translate, {
            requireParameters: true,
          }),
          temperature,
          prompt: JSON.stringify(texts),
          output: Output.object({
            schema: translationModelSchema,
          }),
        });

        if (response.totalUsage.totalTokens !== undefined) {
          metrics.llmTokensConsumed.observe(
            { category: "translateRecipeFields" },
            response.totalUsage.totalTokens,
          );
        }

        const translated = response.output?.translations;
        if (!translated || translated.length !== texts.length) {
          return undefined;
        }
        return translated;
      },
    );

    if (!llmResponse) {
      throw new Error(
        "Translation model returned an unusable response after retries",
      );
    }

    metrics.recipeTranslated.inc({ target_lang: targetLang, engine });

    return llmResponse;
  } catch (e) {
    metrics.recipeTranslationFailed.inc({ target_lang: targetLang, engine });
    throw e;
  }
};
