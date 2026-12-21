export const hex = (bytes: ArrayBuffer | Uint8Array) =>
  [...new Uint8Array(bytes)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
export const hash = async (value: string | ArrayBuffer | Uint8Array) =>
  hex(
    await crypto.subtle.digest(
      "SHA-256",
      typeof value === "string" ? new TextEncoder().encode(value) : value,
    ),
  );
export const token = () => hex(crypto.getRandomValues(new Uint8Array(32)));
