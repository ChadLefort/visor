import * as z from 'zod/mini';

export const BoxSchema = z.object({
  x: z.number(),
  y: z.number(),
  width: z.number(),
  height: z.number(),
});

export const PickedSourceSchema = z.object({
  framework: z.enum(['React', 'Vue', 'Svelte', 'Angular']),
  /** Outermost first, like App › Settings › SaveButton. */
  components: z.array(z.string()),
  file: z.optional(z.string()),
});

export type PickedSource = z.infer<typeof PickedSourceSchema>;

export const PickedElementSchema = z.object({
  selector: z.string(),
  html: z.string(),
  text: z.string(),
  styles: z.record(z.string(), z.string()),
  source: z.optional(PickedSourceSchema),
});

export type PickedElement = z.infer<typeof PickedElementSchema>;

export const BrowserPickSchema = z.object({
  kind: z.enum(['element', 'view']),
  url: z.string(),
  title: z.string(),
  /** PNG, base64 without a data URL prefix. */
  image: z.string(),
  /** The screenshot's size in CSS pixels; the image itself may be larger on a dense display. */
  size: z.object({ width: z.number(), height: z.number() }),
  box: z.optional(BoxSchema),
  element: z.optional(PickedElementSchema),
});

export type BrowserPick = z.infer<typeof BrowserPickSchema>;

export const MAX_PICKS = 4;

export const MAX_PICK_HTML = 1500;

const attribute = (value: string) => value.replaceAll('&', '&amp;').replaceAll('"', '&quot;');

const unattribute = (value: string) => value.replaceAll('&quot;', '"').replaceAll('&amp;', '&');

const sourceLines = (source?: PickedSource) =>
  source
    ? [
        ...(source.file ? [`Source: ${source.file}`] : []),
        ...(source.components.length
          ? [`Components (${source.framework}): ${source.components.join(' › ')}`]
          : []),
      ]
    : [];

const elementLines = (element: PickedElement) => [
  `Selector: ${element.selector}`,
  ...sourceLines(element.source),
  ...(element.text ? [`Text: ${element.text}`] : []),
  `Styles: ${Object.entries(element.styles)
    .map(([name, value]) => `${name}: ${value}`)
    .join('; ')}`,
  'HTML:',
  element.html,
];

export const selectorName = (selector: string) =>
  (selector.split(' > ').at(-1) ?? selector).replace(/:nth-of-type\(\d+\)$/, '');

const TAG = 'browser-pick';

export const pickMessage = ({ kind, url, title, element }: BrowserPick) => {
  const body = element
    ? elementLines(element)
    : ['A screenshot of the page as it looks in the browser pane.'];

  // A page can't end the block early.
  const safe = body.join('\n').replaceAll(`</${TAG}>`, `<\\/${TAG}>`);

  return `<${TAG} kind="${kind}" page="${attribute(url)}" title="${attribute(title)}">\n${safe}\n</${TAG}>`;
};

export type MessagePick = {
  kind: BrowserPick['kind'];
  page: string;
  title: string;
  selector?: string;
  source?: string;
  details: string;
};

const BLOCK = new RegExp(
  `<${TAG} kind="(element|view)" page="([^"]*)" title="([^"]*)">\\n([\\s\\S]*?)\\n</${TAG}>`,
  'g',
);

const line = (details: string, label: string) =>
  details
    .split('\n')
    .find((entry) => entry.startsWith(`${label}: `))
    ?.slice(label.length + 2);

export const messagePicks = (text: string) => {
  const picks: MessagePick[] = [];

  const rest = text.replace(
    BLOCK,
    (_block, kind: string, page: string, title: string, details: string) => {
      picks.push({
        kind: kind === 'view' ? 'view' : 'element',
        page: unattribute(page),
        title: unattribute(title),
        selector: line(details, 'Selector'),
        source: line(details, 'Source'),
        details,
      });

      return '';
    },
  );

  return { text: rest.trim(), picks };
};

export const pickHost = (page: string) => {
  const url = URL.parse(page);

  return url?.host ? `${url.host}${url.pathname === '/' ? '' : url.pathname}` : page;
};

export const pickFileName = (source?: string) => source?.split('/').pop() || undefined;

export type PickDetailRow = { label: string; value: string };

export type ParsedPickDetails = {
  visibleRows: PickDetailRow[];
  framework?: string;
  html?: string;
};

const COMPONENTS_LABEL = /^Components \((\w+)\)$/;

export const pickDetailLabel = (label: string) =>
  COMPONENTS_LABEL.test(label) ? 'Components' : label;

export const parsePickDetails = (details: string): ParsedPickDetails => {
  const lines = details.split('\n');
  const htmlIndex = lines.indexOf('HTML:');
  const head = htmlIndex === -1 ? lines : lines.slice(0, htmlIndex);

  const rows = head.flatMap((entry) => {
    const split = entry.indexOf(': ');

    return split > 0 ? [{ label: entry.slice(0, split), value: entry.slice(split + 2) }] : [];
  });

  const framework = rows.map((row) => COMPONENTS_LABEL.exec(row.label)?.[1]).find(Boolean);
  const html = htmlIndex === -1 ? undefined : lines.slice(htmlIndex + 1).join('\n');

  return {
    visibleRows: rows.filter((row) => row.label !== 'Source'),
    ...(framework ? { framework } : {}),
    ...(html === undefined ? {} : { html }),
  };
};

// A pick's screenshot is sent after the owner's own images, so the last ones are the picks'.
export const splitMessagePicks = <T>(
  text: string,
  images: readonly T[],
): { text: string; images: T[]; picks: (MessagePick & { image?: T })[] } => {
  const parsed = messagePicks(text);

  if (parsed.picks.length === 0) return { text, images: [...images], picks: [] };

  const own = images.length - parsed.picks.length;

  return {
    text: parsed.text,
    images: images.slice(0, Math.max(own, 0)),
    picks: parsed.picks.map((pick, index) => ({
      ...pick,
      ...(own + index >= 0 ? { image: images[own + index] } : {}),
    })),
  };
};
