// Mermaid's self-contained build, which artifacts.ts imports as text.
declare module 'mermaid/dist/mermaid.min.js' {
  const script: string;
  export default script;
}
