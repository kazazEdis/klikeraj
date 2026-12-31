// Shrink a photo to a JPEG for local storage. Drawing it again also drops
// embedded metadata such as the location.
export async function compress(file: File) {
  const image = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 1600 / Math.max(image.width, image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw Error();
    // JPEG has no transparency. Put transparent images on white, not black.
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    const jpeg = canvas.toDataURL('image/jpeg', 0.82);
    if (!validPhoto(jpeg)) throw Error();
    return jpeg;
  } finally {
    image.close();
  }
}
export function validPhoto(data: unknown): data is string {
  return (
    typeof data === 'string' &&
    data.length <= 6000000 &&
    /^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+=*$/.test(data)
  );
}
