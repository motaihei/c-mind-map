export {};

type AttachedFile = {
  path: string;
  name: string;
};

declare global {
  interface Window {
    cMindMap?: {
      chooseFile: () => Promise<AttachedFile[]>;
      chooseFolder: () => Promise<AttachedFile[]>;
      openFile: (filePath: string) => Promise<{ ok: boolean; error?: string }>;
      showInFolder: (filePath: string) => Promise<{ ok: boolean; error?: string }>;
      openUrl: (url: string) => Promise<{ ok: boolean; error?: string }>;
      exportMarkdown: (
        fileName: string,
        content: string,
      ) => Promise<{ ok: boolean; path?: string; name?: string; canceled?: boolean; error?: string }>;
    };
    __openedFilePath?: string;
    __shownFilePath?: string;
    __openedUrl?: string;
    __exportedMarkdown?: { fileName: string; content: string };
  }
}
