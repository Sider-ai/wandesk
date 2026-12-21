declare module "*?raw" {
  const content: string;
  export default content;
}
declare module "*.wasm?module" {
  const wasm: WebAssembly.Module;
  export default wasm;
}
