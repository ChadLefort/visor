const files = new Map<string, Promise<string>>();

const download = async (src: string) => {
  const response = await fetch(src);

  if (!response.ok) throw new Error(`${src} answered ${response.status}`);

  // oxlint-disable-next-line react-doctor/no-create-object-url-without-revoke -- kept while the page is open, so going back to a theme starts at once
  return URL.createObjectURL(await response.blob());
};

// oxlint-disable-next-line visor/comments -- Safari only plays video from a server that sends parts of a file, and Cloudflare sends static files whole, so all of it loads first
export const load = (src: string) => {
  const file = files.get(src) ?? download(src);

  files.set(src, file);

  return file;
};
