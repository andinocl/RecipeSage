import { prisma } from "@recipesage/prisma";
import { translateTexts } from "@recipesage/util/server/ml";
import { recordCreditsSpent } from "@recipesage/util/server/general";
import { assertCreditsAvailableTrpc } from "@recipesage/util/server/trpc";
import { authenticatedProcedure } from "../../trpc";
import { TRPCError } from "@trpc/server";
import { z } from "zod";

const TRANSLATION_ENGINE_PREFIX = "ai";

// Fields translated as single units, in a fixed order so the flat text
// array sent to the translation engine can be reassembled positionally.
const SCALAR_FIELDS = [
  "title",
  "description",
  "yield",
  "activeTime",
  "totalTime",
  "notes",
] as const;

const lineSplitRegex = /\r?\n/;

const translationOutputSchema = z.object({
  recipeId: z.uuid(),
  targetLang: z.string(),
  title: z.string(),
  description: z.string(),
  yield: z.string(),
  activeTime: z.string(),
  totalTime: z.string(),
  notes: z.string(),
  ingredients: z.string(),
  instructions: z.string(),
  translatedAt: z.date(),
});

export const getTranslation = authenticatedProcedure
  .meta({
    openapi: {
      method: "POST",
      path: "/translations/getTranslation",
      tags: ["translations"],
      summary:
        "Fetch a machine-translated copy of a recipe's viewable fields, translating and caching on first request or when the recipe has changed since it was last translated",
      protect: true,
    },
  })
  .input(
    z.object({
      recipeId: z.uuid(),
      targetLang: z.enum(["en", "es"]),
    }),
  )
  .output(translationOutputSchema)
  .mutation(async ({ ctx, input }) => {
    const recipe = await prisma.recipe.findUnique({
      where: { id: input.recipeId },
      select: {
        id: true,
        updatedAt: true,
        title: true,
        description: true,
        yield: true,
        activeTime: true,
        totalTime: true,
        notes: true,
        ingredients: true,
        instructions: true,
      },
    });
    if (!recipe) {
      throw new TRPCError({
        message: "Recipe not found",
        code: "NOT_FOUND",
      });
    }

    const cached = await prisma.recipeTranslation.findUnique({
      where: {
        recipeId_targetLang: {
          recipeId: input.recipeId,
          targetLang: input.targetLang,
        },
      },
    });
    if (cached && cached.sourceUpdatedAt >= recipe.updatedAt) {
      return {
        recipeId: input.recipeId,
        targetLang: input.targetLang,
        title: cached.title,
        description: cached.description,
        yield: cached.yield,
        activeTime: cached.activeTime,
        totalTime: cached.totalTime,
        notes: cached.notes,
        ingredients: cached.ingredients,
        instructions: cached.instructions,
        translatedAt: cached.updatedAt,
      };
    }

    // Only spend credits (and hit the AI provider) on an actual cache
    // miss/staleness -- a cache hit above returns before this point.
    await assertCreditsAvailableTrpc(ctx.session.userId, "recipeTranslation");

    const ingredientLines = recipe.ingredients.split(lineSplitRegex);
    const instructionLines = recipe.instructions.split(lineSplitRegex);

    const textsToTranslate = [
      ...SCALAR_FIELDS.map((field) => recipe[field]),
      ...ingredientLines,
      ...instructionLines,
    ];

    let translated: string[];
    try {
      translated = await translateTexts(textsToTranslate, input.targetLang);
    } catch (e) {
      throw new TRPCError({
        message: "Failed to translate recipe",
        code: "INTERNAL_SERVER_ERROR",
        cause: e,
      });
    }

    await recordCreditsSpent(ctx.session.userId, "recipeTranslation");

    const translatedScalars = translated.slice(0, SCALAR_FIELDS.length);
    const translatedIngredientLines = translated.slice(
      SCALAR_FIELDS.length,
      SCALAR_FIELDS.length + ingredientLines.length,
    );
    const translatedInstructionLines = translated.slice(
      SCALAR_FIELDS.length + ingredientLines.length,
    );

    const translatedScalarFields = Object.fromEntries(
      SCALAR_FIELDS.map((field, idx) => [field, translatedScalars[idx]]),
    ) as Record<(typeof SCALAR_FIELDS)[number], string>;

    const translatedIngredients = translatedIngredientLines.join("\n");
    const translatedInstructions = translatedInstructionLines.join("\n");

    const saved = await prisma.recipeTranslation.upsert({
      where: {
        recipeId_targetLang: {
          recipeId: input.recipeId,
          targetLang: input.targetLang,
        },
      },
      create: {
        recipeId: input.recipeId,
        targetLang: input.targetLang,
        ...translatedScalarFields,
        ingredients: translatedIngredients,
        instructions: translatedInstructions,
        sourceUpdatedAt: recipe.updatedAt,
        engine: TRANSLATION_ENGINE_PREFIX,
      },
      update: {
        ...translatedScalarFields,
        ingredients: translatedIngredients,
        instructions: translatedInstructions,
        sourceUpdatedAt: recipe.updatedAt,
        engine: TRANSLATION_ENGINE_PREFIX,
      },
    });

    return {
      recipeId: input.recipeId,
      targetLang: input.targetLang,
      title: saved.title,
      description: saved.description,
      yield: saved.yield,
      activeTime: saved.activeTime,
      totalTime: saved.totalTime,
      notes: saved.notes,
      ingredients: saved.ingredients,
      instructions: saved.instructions,
      translatedAt: saved.updatedAt,
    };
  });
