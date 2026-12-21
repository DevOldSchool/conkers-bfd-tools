export const modelViewer = () => window.modelDesk;
export const readViewerBytes = async (key: string) =>
  new Uint8Array(await window.nativeViewer.read(key));
