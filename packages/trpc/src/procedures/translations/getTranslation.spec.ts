import { vi, beforeEach } from "vitest";
import { prisma } from "@recipesage/prisma";
import { recipeFactory } from "@recipesage/util/server/general";
import { test } from "../../testutils";

const { translateTextsMock } = vi.hoisted(() => ({
  translateTextsMock: vi.fn(),
}));

vi.mock("@recipesage/util/server/general", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@recipesage/util/server/general")>();
  return {
    ...actual,
    translateTexts: (...args: unknown[]) => translateTextsMock(...args),
  };
});

// Uppercases every input so tests can assert on translation output without
// depending on real translation semantics.
const mockUppercaseTranslation = () => {
  translateTextsMock.mockImplementation((texts: string[]) =>
    Promise.resolve(texts.map((t) => t.toUpperCase())),
  );
};

describe("getTranslation", () => {
  beforeEach(() => {
    translateTextsMock.mockReset();
  });

  describe("success", () => {
    test("translates and caches a recipe on first request", async ({
      trpc,
      user,
    }) => {
      mockUppercaseTranslation();

      const recipe = await prisma.recipe.create({
        data: {
          ...recipeFactory(user.id),
          ingredients: "1 cup flour\n2 eggs",
          instructions: "Mix well\nBake at 350",
        },
      });

      const response = await trpc.translations.getTranslation({
        recipeId: recipe.id,
        targetLang: "es",
      });

      expect(response.title).toEqual(recipe.title.toUpperCase());
      expect(response.ingredients).toEqual("1 CUP FLOUR\n2 EGGS".toUpperCase());
      expect(response.instructions).toEqual(
        "MIX WELL\nBAKE AT 350".toUpperCase(),
      );

      const cached = await prisma.recipeTranslation.findUnique({
        where: {
          recipeId_targetLang: { recipeId: recipe.id, targetLang: "es" },
        },
      });
      expect(cached).not.toBeNull();
      expect(cached?.engine).toEqual("libretranslate");

      await prisma.recipeTranslation.deleteMany({
        where: { recipeId: recipe.id },
      });
    });

    test("returns the cached translation without re-translating when the recipe is unchanged", async ({
      trpc,
      user,
    }) => {
      mockUppercaseTranslation();

      const recipe = await prisma.recipe.create({
        data: recipeFactory(user.id),
      });

      await trpc.translations.getTranslation({
        recipeId: recipe.id,
        targetLang: "es",
      });
      expect(translateTextsMock).toHaveBeenCalledTimes(1);

      const response = await trpc.translations.getTranslation({
        recipeId: recipe.id,
        targetLang: "es",
      });
      expect(translateTextsMock).toHaveBeenCalledTimes(1);
      expect(response.title).toEqual(recipe.title.toUpperCase());

      await prisma.recipeTranslation.deleteMany({
        where: { recipeId: recipe.id },
      });
    });

    test("re-translates once the recipe has been updated since the cached translation", async ({
      trpc,
      user,
    }) => {
      mockUppercaseTranslation();

      const recipe = await prisma.recipe.create({
        data: recipeFactory(user.id),
      });

      await trpc.translations.getTranslation({
        recipeId: recipe.id,
        targetLang: "es",
      });
      expect(translateTextsMock).toHaveBeenCalledTimes(1);

      const updated = await prisma.recipe.update({
        where: { id: recipe.id },
        data: { title: "A brand new title" },
      });

      const response = await trpc.translations.getTranslation({
        recipeId: recipe.id,
        targetLang: "es",
      });
      expect(translateTextsMock).toHaveBeenCalledTimes(2);
      expect(response.title).toEqual(updated.title.toUpperCase());

      await prisma.recipeTranslation.deleteMany({
        where: { recipeId: recipe.id },
      });
    });
  });

  describe("error", () => {
    test("throws when the recipe does not exist", async ({ trpc }) => {
      mockUppercaseTranslation();

      await expect(
        trpc.translations.getTranslation({
          recipeId: "00000000-0c70-4718-aacc-05add19096b5",
          targetLang: "es",
        }),
      ).rejects.toThrow("Recipe not found");
    });

    test("surfaces a translation engine failure", async ({ trpc, user }) => {
      translateTextsMock.mockRejectedValue(new Error("boom"));

      const recipe = await prisma.recipe.create({
        data: recipeFactory(user.id),
      });

      await expect(
        trpc.translations.getTranslation({
          recipeId: recipe.id,
          targetLang: "es",
        }),
      ).rejects.toThrow("Failed to translate recipe");
    });
  });
});
