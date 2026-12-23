import { userLine } from './outline';

export const pendingText = ({ text, images }: { text: string; images: number }) => {
  if (text.trim()) {
    return userLine(text);
  }

  return images === 1 ? '1 image' : `${images} images`;
};
