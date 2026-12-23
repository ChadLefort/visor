const files = new Map<string, Promise<string>>();

const download = async (src: string) => {
  const response = await fetch(src);

  if (!response.ok) throw new Error(`${src} answered ${response.status}`);

  // oxlint-disable-next-line react-doctor/no-create-object-url-without-revoke -- kept while the page is open, so going back to a theme starts at once
  return URL.createObjectURL(await response.blob());
};

// oxlint-disable-next-line visor/comments -- how Safari and Cloudflare behave
/**
 * The address of a recording once all of it is here. Safari only plays a video from a server that
 * can send parts of a file, and Cloudflare always sends a static file whole.
 */
export const load = (src: string) => {
  const file = files.get(src) ?? download(src);

  files.set(src, file);

  return file;
};
