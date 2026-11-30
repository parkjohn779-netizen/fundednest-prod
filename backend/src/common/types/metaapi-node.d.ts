// Classic "node" moduleResolution doesn't consult package.json "exports"
// subpaths, so it can't see the declarations for 'metaapi.cloud-sdk/node'
// (the Node-safe build - see metaApiProvider.ts for why the plain package
// specifier isn't used, as it resolves to a browser bundle at runtime).
// This re-exports the main package's own types under that subpath so both
// the type checker and Node's real module resolution agree on where the
// code actually lives - a tsconfig "paths" remap would fix the former but
// redirect real `require()` calls too, breaking it at runtime.
declare module 'metaapi.cloud-sdk/node' {
  export * from 'metaapi.cloud-sdk';
  export { default } from 'metaapi.cloud-sdk';
}
