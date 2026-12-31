import { IconButton } from '@visor/ui/controls/controls';
import { X } from 'lucide-react';
import type { FC } from 'react';

import type { LinkedItem } from './linked-items';
import { useItemMenu } from './useItemMenu';
import './assets/linked.css';

type LinkedRowProps = { item: LinkedItem; onLeave?: () => void };

const LinkedRow: FC<LinkedRowProps> = ({ item, onLeave }) => {
  const { name, icon, title, detail, hint, status, open, remove } = item;
  const menu = useItemMenu(item);

  const words = (
    <>
      <span className="linked-row-icon">{icon}</span>
      <span className="linked-row-words" title={hint}>
        <span className="linked-row-title">{title}</span>
        {detail && (
          <span className="linked-row-detail" title={detail}>
            {detail}
          </span>
        )}
      </span>
      {status}
    </>
  );

  return (
    <li className="linked-row" {...menu}>
      {open ? (
        open({ className: 'linked-row-open', onClick: onLeave, children: words })
      ) : (
        <span className="linked-row-open">{words}</span>
      )}
      {remove && (
        <IconButton label={`Remove link to ${name}`} className="linked-row-remove" onPress={remove}>
          <X size={14} aria-hidden="true" />
        </IconButton>
      )}
    </li>
  );
};

type LinkedRowsProps = { items: LinkedItem[]; label: string; onLeave?: () => void };

export const LinkedRows: FC<LinkedRowsProps> = ({ items, label, onLeave }) => (
  // oxlint-disable-next-line react-doctor/no-redundant-roles -- Safari drops list semantics with list-style: none; the role restores them.
  <ul className="linked-rows" role="list" aria-label={label}>
    {items.map((item) => (
      <LinkedRow key={item.id} item={item} onLeave={onLeave} />
    ))}
  </ul>
);
