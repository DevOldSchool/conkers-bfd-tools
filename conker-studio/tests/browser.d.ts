interface Window {
  __TAURI_INTERNALS__: {
    invoke(
      name: string,
      args: {
        key: string;
        action: string;
        name: string;
        data: string;
        handle?: number;
        channel: Window["testChannel"];
      } & ArrayLike<number>,
      options: { headers: Record<string, string> },
    ): Promise<unknown>;
    transformCallback?(): number;
    unregisterCallback?(): void;
  };
  testChannel: { onmessage(data: unknown): void };
  adapter(name: string, args: object): Promise<string | void>;
  rejectSnapshot?: boolean;
  artifact: { filename: string; bytes: number[] };
}
