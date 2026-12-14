export const DEFAULT_PROFILE_COVER = '/brand/default-profile-cover.svg';

const LEGACY_PROFILE_COVERS = new Set([
  '/scenes/heart_garden.jpg',
  '/scenes/city_park.jpg',
  '/scenes/monument_park.jpg',
]);

export function getProfileCover(url?: string) {
  return url && !LEGACY_PROFILE_COVERS.has(url) ? url : DEFAULT_PROFILE_COVER;
}

export async function prepareProfileCover(file: File): Promise<string> {
  const source = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = source;
    await image.decode();

    const scale = Math.min(1, 1280 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Could not prepare cover image');

    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.82);
  } finally {
    URL.revokeObjectURL(source);
  }
}
