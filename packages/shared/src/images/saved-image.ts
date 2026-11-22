/** How `generate_image` starts telling the agent where it saved the picture. */
export const savedImageSentence = (path: string) => `Saved the image to ${path}.`;

/** The saved picture's path, read back out of that sentence, so a reply that embeds it again can go. */
export const SAVED_IMAGE = /Saved the image to (.+?\.(?:png|jpg|webp))\./;
