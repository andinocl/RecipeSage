import { router } from "../../trpc";
import { getTranslation } from "./getTranslation";

export const translationsRouter = router({
  getTranslation,
});
