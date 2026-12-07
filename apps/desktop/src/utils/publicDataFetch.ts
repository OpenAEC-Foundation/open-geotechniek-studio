import { IS_PLATFORM } from "./buildMode";
import i18next from "i18next";
/** Public services are unavailable in the managed frame. Fail before making a request. */
export const publicDataFetch: typeof fetch = (input, init) => {
  if (IS_PLATFORM) return Promise.reject(new Error(i18next.t("common:docs.externalData")));
  return globalThis.fetch(input, init);
};
