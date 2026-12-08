import { IconButton, Modal } from '@visor/ui/controls/controls';
import { MoveUpRight, PenLine, Square, Undo2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { FC, PointerEvent } from 'react';
import {
  Button,
  Dialog,
  Heading,
  ModalOverlay,
  ToggleButton,
  ToggleButtonGroup,
} from 'react-aria-components';

import { drawMark, drawOutline } from './compose';
import { markPick } from './picks';
import type { Mark, PendingPick } from './picks';

const TOOLS = [
  { id: 'arrow', label: 'Arrow', icon: MoveUpRight },
  { id: 'box', label: 'Box', icon: Square },
  { id: 'pen', label: 'Pen', icon: PenLine },
] as const;

type Tool = Mark['tool'];

const usePaint = (item: PendingPick, marks: Mark[]) => {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [image, setImage] = useState<HTMLImageElement>();

  useEffect(() => {
    const loaded = new Image();
    const ready = () => setImage(loaded);

    loaded.addEventListener('load', ready, { once: true });
    loaded.src = `data:image/png;base64,${item.pick.image}`;

    return () => loaded.removeEventListener('load', ready);
  }, [item.pick.image]);

  useEffect(() => {
    const element = canvas.current;
    const context = element?.getContext('2d');

    if (!element || !context || !image) return;

    const { width, height } = item.pick.size;
    const scale = image.naturalWidth / width;

    element.width = Math.round(width * scale);
    element.height = Math.round(height * scale);
    context.drawImage(image, 0, 0, element.width, element.height);
    context.scale(scale, scale);
    drawOutline(context, item.pick.box);

    for (const mark of marks) drawMark(context, mark);
  }, [image, item.pick, marks]);

  return canvas;
};

const useDrawing = (item: PendingPick, tool: Tool) => {
  const [marks, setMarks] = useState(item.marks);
  const drawing = useRef(false);

  const point = (event: PointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = item.pick.size.width / rect.width;

    return { x: (event.clientX - rect.left) * ratio, y: (event.clientY - rect.top) * ratio };
  };

  const handlers = {
    onPointerDown: (event: PointerEvent<HTMLCanvasElement>) => {
      const start = point(event);

      event.currentTarget.setPointerCapture(event.pointerId);
      drawing.current = true;
      setMarks((current) => [...current, { tool, points: [start, start] }]);
    },
    onPointerMove: (event: PointerEvent<HTMLCanvasElement>) => {
      if (!drawing.current) return;

      const next = point(event);

      setMarks((current) => {
        const last = current.at(-1);

        if (!last) return current;

        const points =
          last.tool === 'pen' ? [...last.points, next] : [last.points[0] ?? next, next];

        return [...current.slice(0, -1), { ...last, points }];
      });
    },
    onPointerUp: () => {
      drawing.current = false;
    },
    onPointerCancel: () => {
      drawing.current = false;
    },
  };

  return { marks, setMarks, handlers };
};

type PickMarkupProps = {
  ticketKey: string;
  item: PendingPick;
  onClose: () => void;
};

export const PickMarkup: FC<PickMarkupProps> = ({ ticketKey, item, onClose }) => {
  const [tool, setTool] = useState<Tool>('arrow');
  const { marks, setMarks, handlers } = useDrawing(item, tool);
  const canvas = usePaint(item, marks);

  return (
    <ModalOverlay
      className="image-preview-overlay dialog-overlay"
      isOpen
      isDismissable
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Modal className="pick-markup">
        <Dialog className="pick-markup-dialog">
          <header>
            <Heading slot="title">Mark up</Heading>
            <ToggleButtonGroup
              className="pick-markup-tools"
              aria-label="Drawing tool"
              selectionMode="single"
              disallowEmptySelection
              selectedKeys={[tool]}
              onSelectionChange={(keys) => {
                const [next] = [...keys];
                const found = TOOLS.find((option) => option.id === next);

                if (found) setTool(found.id);
              }}
            >
              {TOOLS.map(({ id, label, icon: Icon }) => (
                <ToggleButton key={id} id={id} className="filter-chip" aria-label={label}>
                  <Icon size={16} />
                  {label}
                </ToggleButton>
              ))}
            </ToggleButtonGroup>
            <IconButton
              label="Undo"
              isDisabled={!marks.length}
              onPress={() => setMarks((current) => current.slice(0, -1))}
            >
              <Undo2 size={17} />
            </IconButton>
            <IconButton label="Close" onPress={onClose}>
              <X size={18} />
            </IconButton>
          </header>
          <canvas
            ref={canvas}
            className="pick-markup-canvas"
            style={{ aspectRatio: `${item.pick.size.width} / ${item.pick.size.height}` }}
            aria-label="Screenshot to draw on"
            {...handlers}
          />
          <footer>
            <Button
              className="button button-quiet"
              isDisabled={!marks.length}
              onPress={() => setMarks([])}
            >
              Clear
            </Button>
            <Button
              className="button button-primary"
              onPress={() => {
                markPick(ticketKey, item.id, marks);
                onClose();
              }}
            >
              Done
            </Button>
          </footer>
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
};
