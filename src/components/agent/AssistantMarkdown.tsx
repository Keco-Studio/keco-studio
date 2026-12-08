'use client';

import { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import styles from './ChatPanel.module.css';
import { collapseMarkdownThematicBreaks } from './collapseMarkdownThematicBreaks';
import { isInAppUrl, openExternalUrl } from '@/lib/desktopRuntime';

export function AssistantMarkdown({ markdown }: { markdown: string }) {
  const normalized = collapseMarkdownThematicBreaks(markdown);
  const [linkError, setLinkError] = useState<string | null>(null);

  return (
    <div className={styles.markdown}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          hr: () => null,
          a: ({ node: _node, href, onClick, ...props }) => {
            const external = Boolean(href && !isInAppUrl(href));
            return (
              <a
                {...props}
                href={href}
                onClick={(event) => {
                  onClick?.(event);
                  if (event.defaultPrevented || !href || !external) return;
                  event.preventDefault();
                  setLinkError(null);
                  void openExternalUrl(href, 'content', 'new-tab').catch((openError: unknown) => {
                    setLinkError(openError instanceof Error ? openError.message : 'Unable to open this link.');
                  });
                }}
              />
            );
          },
          code: ({ node: _node, className, children, ...props }) => {
            const isBlock = typeof className === 'string' && className.includes('language-');
            if (isBlock) {
              return (
                <code className={className} {...props}>
                  {children}
                </code>
              );
            }
            return (
              <code className={styles.entityChip} {...props}>
                {children}
              </code>
            );
          },
          strong: ({ node: _node, children, ...props }) => (
            <strong className={styles.entityChip} {...props}>
              {children}
            </strong>
          ),
          table: ({ node: _node, ...props }) => (
            <div className={styles.markdownTableWrap}>
              <table {...props} className={styles.markdownTable} />
            </div>
          ),
        }}
      >
        {normalized}
      </ReactMarkdown>
      {linkError && <div className={styles.errorBubble} role="alert">{linkError}</div>}
    </div>
  );
}

export default AssistantMarkdown;
