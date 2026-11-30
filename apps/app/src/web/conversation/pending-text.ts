export const pendingText = ({ text, images }: { text: string; images: number }) => {
  if (text.trim()) {
    return text;
  }

  return images === 1 ? '1 image' : `${images} images`;
};
