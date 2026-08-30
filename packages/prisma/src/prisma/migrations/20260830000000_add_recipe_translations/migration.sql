-- CreateTable
CREATE TABLE "RecipeTranslations" (
    "id" UUID NOT NULL,
    "recipeId" UUID NOT NULL,
    "targetLang" VARCHAR(8) NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "yield" TEXT NOT NULL,
    "activeTime" TEXT NOT NULL,
    "totalTime" TEXT NOT NULL,
    "notes" TEXT NOT NULL,
    "ingredients" TEXT NOT NULL,
    "instructions" TEXT NOT NULL,
    "sourceUpdatedAt" TIMESTAMPTZ(6) NOT NULL,
    "engine" VARCHAR(64) NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "RecipeTranslations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "recipe_translations_recipe_id_target_lang" ON "RecipeTranslations"("recipeId", "targetLang");

-- AddForeignKey
ALTER TABLE "RecipeTranslations" ADD CONSTRAINT "RecipeTranslations_recipeId_fkey" FOREIGN KEY ("recipeId") REFERENCES "Recipes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
