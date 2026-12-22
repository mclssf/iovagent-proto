const recent = new Map<string, string>();
const limit = 16;

export function cachedLocationImage(key: string) {
  const image = recent.get(key);
  if (image) {
    recent.delete(key);
    recent.set(key, image);
  }
  return image;
}

export function rememberLocationImage(key: string, image: string) {
  recent.set(key, image);
  if (recent.size > limit) recent.delete(recent.keys().next().value!);
}
