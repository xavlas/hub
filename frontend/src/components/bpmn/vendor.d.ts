// diagram-js-minimap ships no types. Its ESM entry is imported by path: the package has no `exports` and its `main`
// is a CommonJS build that Vitest would load instead of the ESM one Vite bundles.
declare module "diagram-js-minimap/dist/index.esm.js" {
  const minimapModule: { __init__: string[]; [service: string]: unknown };
  export default minimapModule;
}
