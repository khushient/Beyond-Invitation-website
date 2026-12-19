// Keep only a fingerprint and a random secret in this tab. The server owns
// expiry and independently checks the resolved cart, payment key and identity.
const memory = new Map<string, string>();

function hex(bytes: Uint8Array) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
}

export async function checkoutAttempt(payload: string) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(payload),
  );
  const key = `beyond-checkout-attempt:${hex(new Uint8Array(digest))}`;
  let id = memory.get(key);
  try {
    id ??= sessionStorage.getItem(key) ?? undefined;
  } catch {
    // The in-memory fallback also survives closing and reopening the modal.
  }
  if (!id || !/^[a-f0-9]{64}$/.test(id)) {
    id = hex(crypto.getRandomValues(new Uint8Array(32)));
    try {
      sessionStorage.setItem(key, id);
    } catch {
      memory.set(key, id);
    }
  }
  return {
    id,
    clear() {
      if (memory.get(key) === id) memory.delete(key);
      try {
        if (sessionStorage.getItem(key) === id) sessionStorage.removeItem(key);
      } catch {
        // Storage may be unavailable in private browsing.
      }
    },
  };
}
