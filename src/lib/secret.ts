// Browser preview: the keychain stand-in is the browser's own storage. The phone uses secret.native.ts.
function storage(): Storage | undefined {
  try { return globalThis.localStorage ?? undefined; } catch { return undefined; }
}

export async function readSecret(key: string): Promise<string | null | undefined> {
  try { return storage()?.getItem(`quarterbook.secret.${key}`) ?? null; } catch { return undefined; }
}

export async function writeSecret(key: string, value: string): Promise<boolean> {
  try {
    const s = storage();
    if (!s) return false;
    s.setItem(`quarterbook.secret.${key}`, value);
    return true;
  } catch { return false; }
}

export const readPurchaseSecret = () => readSecret('pro');
export async function writePurchaseSecret(value: string) {
  const saved = await writeSecret('pro', value);
  return { saved, complete: saved };
}
