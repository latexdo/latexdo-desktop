/** The profile picture is shown small: this is sharp enough everywhere. */
const side = 256;

/** The middle square of a picture, small enough to keep in the settings. */
export async function profilePictureFrom(file: File): Promise<string> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error("This file is not a picture LatexDo can read. Try a JPG or PNG.");
  }
  try {
    const canvas = document.createElement("canvas");
    canvas.width = side;
    canvas.height = side;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("The picture could not be prepared.");
    // A transparent picture gets a plain background, not a black one.
    context.fillStyle = "#fff";
    context.fillRect(0, 0, side, side);
    const crop = Math.min(bitmap.width, bitmap.height);
    context.drawImage(
      bitmap,
      (bitmap.width - crop) / 2,
      (bitmap.height - crop) / 2,
      crop,
      crop,
      0,
      0,
      side,
      side,
    );
    return canvas.toDataURL("image/jpeg", 0.86);
  } finally {
    bitmap.close();
  }
}
