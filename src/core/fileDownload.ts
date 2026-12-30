/**
 * Cross-platform helper to trigger saving a binary file (.qbank ZIP).
 * Uses Tauri dialog+fs when running inside Tauri, or browser Blob download otherwise.
 */
export async function saveBinaryFile(
  bytes: Uint8Array,
  suggestedName: string,
): Promise<boolean> {
  const isTauri =
    typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

  if (isTauri) {
    try {
      const dialog = await import('@tauri-apps/plugin-dialog');
      const fs = await import('@tauri-apps/plugin-fs');
      const filePath = await dialog.save({
        defaultPath: suggestedName,
        filters: [{ name: 'QuizForge 题库包', extensions: ['qbank', 'zip'] }],
      });
      if (!filePath) return false;
      await fs.writeFile(filePath, bytes);
      return true;
    } catch {
      // Fallback to browser download
    }
  }

  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: 'application/zip' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = suggestedName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}
