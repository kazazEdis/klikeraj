// The SHA-256 of a text or a file, as Drive writes it.
export async function digest(content: string | Blob) {
  const bytes = await crypto.subtle.digest(
    'SHA-256',
    typeof content === 'string'
      ? new TextEncoder().encode(content)
      : await content.arrayBuffer(),
  );
  return Array.from(new Uint8Array(bytes), (x) =>
    x.toString(16).padStart(2, '0'),
  ).join('');
}
