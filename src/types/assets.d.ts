/** Metro trata los .wasm como assets: el import devuelve una referencia para expo-asset */
declare module '*.wasm' {
  const asset: number;
  export default asset;
}
