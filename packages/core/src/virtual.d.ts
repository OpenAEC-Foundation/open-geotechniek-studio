// Virtual modules of the core build (scripts/core-build-config.mjs).
declare module "ogs:locales" {
  /** The app's translations: language -> namespace -> keys. */
  const resources: Record<string, Record<string, Record<string, unknown>>>;
  export default resources;
}
declare module "ogs:dom";
