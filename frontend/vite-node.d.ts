declare module "node:path" {
  export function resolve(...paths: string[]): string;
  const path: {
    resolve: typeof resolve;
  };
  export default path;
}

declare const __dirname: string;

declare const process: {
  readonly env: Record<string, string | undefined>;
};
