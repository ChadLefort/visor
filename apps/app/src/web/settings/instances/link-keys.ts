// Its own module, so the pairing prompt every page has doesn't load the rest of linking's hooks.
export const LINK_KEY = ['link'] as const;

export const BACKENDS_KEY = [...LINK_KEY, 'backends'] as const;
