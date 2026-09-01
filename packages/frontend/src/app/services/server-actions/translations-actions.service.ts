import { Injectable } from "@angular/core";

import { ErrorHandlers } from "../http-error-handler.service";
import { ActionsBase, RouterInputs, RouterOutputs } from "./actions-base";

@Injectable({
  providedIn: "root",
})
export class TranslationsActionsService extends ActionsBase {
  getTranslation(
    input: RouterInputs["translations"]["getTranslation"],
    errorHandlers?: ErrorHandlers,
  ): Promise<RouterOutputs["translations"]["getTranslation"] | undefined> {
    return this.passThrough(
      () => this.trpc.translations.getTranslation.mutate(input),
      errorHandlers,
    );
  }
}
