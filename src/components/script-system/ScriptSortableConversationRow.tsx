'use client';

import type { HTMLAttributes, ReactNode } from 'react';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { MenuOutlined } from '@ant-design/icons';
import styles from './ScriptDialogueView.module.css';

type ScriptSortableConversationRowProps = HTMLAttributes<HTMLElement> & {
  itemId: string;
  label: string;
  disabled: boolean;
  rootRef(node: HTMLElement | null): void;
  children: ReactNode;
};

export function ScriptSortableConversationRow({
  itemId,
  label,
  disabled,
  rootRef,
  children,
  style,
  ...properties
}: ScriptSortableConversationRowProps) {
  const { setNodeRef, setActivatorNodeRef, attributes, listeners, transform, transition, isDragging } = useSortable({
    id: itemId,
    disabled,
  });

  return (
    <section
      {...properties}
      ref={(node) => {
        setNodeRef(node);
        rootRef(node);
      }}
      data-conversation-item-id={itemId}
      data-dragging={isDragging || undefined}
      style={{ ...style, transform: CSS.Transform.toString(transform), transition }}
    >
      <button
        {...attributes}
        {...listeners}
        ref={setActivatorNodeRef}
        type="button"
        className={styles.dragHandle}
        aria-label={`Drag to reorder ${label}`}
        title="Drag to reorder"
        disabled={disabled}
      >
        <MenuOutlined aria-hidden />
      </button>
      {children}
    </section>
  );
}
