declare module "encoding-japanese" {
  type ConvertOptions = { from?: string; to: string; type?: "array" | "string" };
  const Encoding: {
    stringToCode(input: string): number[];
    convert(input: number[] | Uint8Array, options: ConvertOptions): number[] | string;
  };
  export default Encoding;
}
