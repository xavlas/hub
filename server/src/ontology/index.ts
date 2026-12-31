// M2 ontology: YAML grammar and loader, catalog, item validation, hashes, completeness.
export {
  type AudienceTable,
  audienceList,
  audienceOf,
  loadAudienceTable,
  parseAudienceTable,
} from "./audience.ts";
export { CompletenessEvaluator, type CompletenessProbe, completenessCypher } from "./completeness.ts";
export {
  contentHash,
  fallbackKeyHashes,
  formHash,
  labelKey,
  labelOf,
  locatorOf,
  suggestAttribute,
  volatileAttributes,
} from "./hashes.ts";
export {
  CatalogError,
  catalogFromFiles,
  checkDraft,
  loadCatalog,
  parseOntology,
  UNRESOLVED_ANCHOR_TYPE,
} from "./loader.ts";
export type {
  AttributeDef,
  AttributeType,
  Catalog,
  ConstraintDef,
  EndpointSpec,
  GraphRules,
  LinkTypeDef,
  NodeTypeDef,
  Ontology,
} from "./types.ts";
export {
  checkEndpoint,
  endpointShape,
  graphIdFits,
  graphIdFor,
  graphIdShape,
  type ItemContext,
  linkClass,
  validateHeader,
  validateItem,
} from "./validate.ts";
