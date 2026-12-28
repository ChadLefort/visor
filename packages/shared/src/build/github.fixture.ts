export const fakeGithub = (latest: string, files: Record<string, BodyInit> = {}) => {
  const asked: string[] = [];

  const answer = async (input: RequestInfo | URL) => {
    const url = input instanceof Request ? input.url : String(input);

    asked.push(url);

    if (url.endsWith('/releases/latest')) {
      return Response.json({ tag_name: `v${latest}`, draft: false, prerelease: false });
    }

    const name = Object.keys(files).find((file) => url.endsWith(`/v${latest}/${file}`));

    if (name === undefined) return new Response(null, { status: 404 });

    const file = await new Response(files[name]).bytes();

    return new Response(file, { headers: { 'content-length': String(file.length) } });
  };

  return { asked, download: Object.assign(answer, { preconnect: fetch.preconnect }) };
};
