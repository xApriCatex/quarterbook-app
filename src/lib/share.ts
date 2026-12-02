// Browser preview versions: files download.
export async function shareText(text: string, name: string, mimeType: string): Promise<boolean> {
  const url = URL.createObjectURL(new Blob([text], { type: mimeType }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}

export function clearFiles() { return true; /* the browser keeps no copies */ }
export const wipeCount = () => 0; // nothing is made in the background in the browser
export const inTurn = <T>(job: () => Promise<T>): Promise<T> => job(); // downloads never share a file
export function finishCleanup() { return true; /* nothing is ever owed in the browser */ }

/** Rule 43ce: ends on every outcome. Cancelled gives null; a file that can't be read is refused in plain words. */
export async function pickText(): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/json,.json';
    input.oncancel = () => resolve(null);
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return resolve(null);
      try { resolve(await file.text()); } catch { reject(new Error(UNREADABLE)); }
    };
    input.click();
  });
}

export const UNREADABLE = "Quarterbook couldn't read that file. Pick the backup file again, or save a fresh copy of it and pick that.";
