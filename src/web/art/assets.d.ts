declare module '*.glb' {
  const asset: import('./prop.ts').PackedProp;
  export default asset;
}
