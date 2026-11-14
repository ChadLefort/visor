import * as z from 'zod/mini';

// What the owner picks out of the browser pane for the agent: an element, or the visible page.

const BoxSchema = z.object({ x: z.number(), y: z.number(), width: z.number(), height: z.number() });

/** Where a picked element lives in the code, from the framework's development build. */
export const PickedSourceSchema = z.object({
  framework: z.enum(['React', 'Vue', 'Svelte', 'Angular']),
  /** Outermost first, like App › Settings › SaveButton. */
  components: z.array(z.string()),
  /** A file, with its line when the framework gives one. */
  file: z.optional(z.string()),
});

export type PickedSource = z.infer<typeof PickedSourceSchema>;

export const PickedElementSchema = z.object({
  selector: z.string(),
  html: z.string(),
  text: z.string(),
  /** The computed styles that usually matter when changing how it looks. */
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
  /** Where the element sits in the screenshot, in CSS pixels. */
  box: z.optional(BoxSchema),
  element: z.optional(PickedElementSchema),
});

export type BrowserPick = z.infer<typeof BrowserPickSchema>;

export const MAX_PICKS = 4;

/** How much of an element's HTML a message carries. */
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

/** The element's own part of its selector, like `button.primary`, for a short label. */
export const selectorName = (selector: string) =>
  (selector.split(' > ').at(-1) ?? selector).replace(/:nth-of-type\(\d+\)$/, '');

const TAG = 'browser-pick';

/**
 * The pick as Visor reads it, beside its screenshot: a tagged block the app turns back into a card.
 * Its screenshot goes with the message as an image.
 */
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

/** The picks a message carries, and its text without them. */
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
