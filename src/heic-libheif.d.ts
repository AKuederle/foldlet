declare module "libheif-js/libheif-wasm/libheif-bundle.mjs" {
  interface HeifImageData {
    data: Uint8ClampedArray;
    width: number;
    height: number;
  }
  interface HeifImage {
    get_width(): number;
    get_height(): number;
    is_primary(): boolean;
    has_alpha_channel(): boolean;
    display(imageData: HeifImageData, callback: (data: HeifImageData | null) => void): void;
    free(): void;
  }
  interface HeifDecoder {
    decode(bytes: Uint8Array): HeifImage[];
  }
  interface LibHeif {
    HeifDecoder: new () => HeifDecoder;
  }
  export default function libheif(): LibHeif;
}
