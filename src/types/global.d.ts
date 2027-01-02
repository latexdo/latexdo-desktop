export {};

declare global {
  interface Window {
    terminalApi: {
      create: (options: { projectId: string }) => Promise<{
        id: number;
        mode: "pty" | "pipe";
        /** Name to show, such as "bash". */
        shell?: string;
        /** Build number of Windows; absent elsewhere. */
        windowsBuild?: number;
      }>;
      write: (id: number, data: string) => void;
      resize: (id: number, cols: number, rows: number) => void;
      dispose: (id: number) => void;
      onData: (callback: (payload: { id: number; data: string }) => void) => () => void;
      onExit: (
        callback: (payload: { id: number; exitCode: number }) => void,
      ) => () => void;
    };
  }
}
