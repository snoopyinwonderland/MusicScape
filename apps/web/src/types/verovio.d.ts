// Verovio ships no TypeScript declarations; only what MusicScape uses (mirrors MusicSearch).
declare module "verovio/wasm" {
  const createVerovioModule: () => Promise<unknown>;
  export default createVerovioModule;
}

declare module "verovio/esm" {
  export class VerovioToolkit {
    constructor(module: unknown);
    destroy(): void;
    setOptions(options: Record<string, unknown>): void;
    loadData(data: string): boolean;
    getLog(): string;
    renderToSVG(page: number, xmlDeclaration?: boolean): string;
  }
}
