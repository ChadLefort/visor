# Meter

Storybook: [`packages/ui/src/controls/controls.Meter.stories.tsx`](../../../../packages/ui/src/controls/controls.Meter.stories.tsx) (`bun run storybook`).

Horizontal gauges for readings against a known capacity (`Meter`) and ongoing work (`ProgressBar`).

**Use it** to show resource usage, memory limits, password strength (`Meter`) or active downloads and indexing (`ProgressBar`). Render React Aria's `Meter` or `ProgressBar` so assistive technology hears both the label and formatted `valueLabel`.

- Track: 6px to 8px tall, `radius-pill` or `radius-xs`, on `panel-light` or `border-subtle`.
- Fill tones for `Meter`: normal readings use `accent` (or series color); approaching capacity switches to `warning` (around 75% to 85%); critical levels switch to `danger` (90%+). Password strength uses four discrete 4px bars (`danger`, `warning`, `accent`, `green`).
- `ProgressBar`: fills in `accent` (or `teal`) for determinate progress with a tabular numeric summary (`62 of 100 MB`), and switches to a pulsing/indeterminate state (`isIndeterminate`) when total size is unknown. Respects `prefers-reduced-motion`.

**The consumer provides** a visible `Label` (or `aria-label`), `value`, `minValue`, `maxValue`, and a human-readable `valueLabel` (such as `"78%, 12.5 of 16 GB"` or `"62 of 100 MB"`).

**Don't** convey threshold status by color alone; always pair the bar with its numeric reading or level word.
