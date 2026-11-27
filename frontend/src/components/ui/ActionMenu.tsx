import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { BatchType, UserStatus } from '../../lib/api/types';

export interface ActionMenuItem {
  key: string;
  label: string;
  onSelect: () => void;
  variant?: 'default' | 'danger';
  dividerBefore?: boolean;
}

export interface ActionMenuProps {
  /** Human-readable person name used in `aria-label="More actions for <personName>"`. */
  personName: string;
  items: ActionMenuItem[];
}

const MENU_ESTIMATED_WIDTH = 208;
const VIEWPORT_PADDING = 12;

/**
 * Helper that builds the standard ordered row action menu items for Students, Teachers, and Manager/User lists:
 * Order: Edit -> Reset password -> Deactivate (or Activate when inactive/archived) -> Archive -> (divider) -> Delete permanently (danger).
 * Only lists actions that are valid for the row's status (e.g., no "Deactivate" on an INACTIVE or ARCHIVED user, no "Archive" on an ARCHIVED user).
 */
export function buildAccountActionMenuItems(opts: {
  status: UserStatus;
  canManageLifecycle?: boolean;
  canDeletePermanently?: boolean;
  onEdit: () => void;
  onResetPassword?: () => void;
  onActivate?: () => void;
  onDeactivate?: () => void;
  onArchive?: () => void;
  onDeletePermanently?: () => void;
}): ActionMenuItem[] {
  const canLifecycle = opts.canManageLifecycle ?? true;
  const canDelete = opts.canDeletePermanently ?? true;

  const items: ActionMenuItem[] = [
    {
      key: 'edit',
      label: 'Edit',
      onSelect: opts.onEdit,
    },
  ];

  if (canLifecycle && opts.onResetPassword) {
    items.push({
      key: 'reset-password',
      label: 'Reset password',
      onSelect: opts.onResetPassword,
    });
  }

  if (canLifecycle) {
    if (opts.status === 'ACTIVE' && opts.onDeactivate) {
      items.push({
        key: 'deactivate',
        label: 'Deactivate',
        onSelect: opts.onDeactivate,
      });
    } else if (opts.status !== 'ACTIVE' && opts.onActivate) {
      items.push({
        key: 'activate',
        label: 'Activate',
        onSelect: opts.onActivate,
      });
    }

    if (opts.status !== 'ARCHIVED' && opts.onArchive) {
      items.push({
        key: 'archive',
        label: 'Archive',
        onSelect: opts.onArchive,
      });
    }

    if (canDelete && opts.onDeletePermanently) {
      items.push({
        key: 'delete-permanently',
        label: 'Delete permanently',
        variant: 'danger',
        dividerBefore: true,
        onSelect: opts.onDeletePermanently,
      });
    }
  }

  return items;
}

/**
 * Reusable accessible three-dot row action menu:
 * - Renders in a `document.body` portal so it is never clipped by a table scroll container.
 * - Flips upward automatically when near the bottom of the viewport.
 * - Closes on outside click and on Escape, returning focus to the trigger button.
 * - Uses `role="menu"` / `role="menuitem"`, `aria-haspopup="menu"`, `aria-expanded`.
 * - ArrowDown / ArrowUp / Home / End move focus between items; Enter and Space activate.
 * - Touch targets are at least 44 px high (`min-h-[44px]`).
 */
export function ActionMenu({ personName, items }: ActionMenuProps) {
  const menuId = useId();
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [coords, setCoords] = useState<{ top: number; left: number; flipUp: boolean }>({
    top: 0,
    left: 0,
    flipUp: false,
  });

  const computePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const estimatedMenuHeight = Math.max(items.length * 46 + 20, 120);
    const actualMenuHeight = menuRef.current?.offsetHeight || estimatedMenuHeight;
    const viewportHeight = window.innerHeight || 800;
    const viewportWidth = window.innerWidth || 1024;

    const spaceBelow = viewportHeight - rect.bottom;
    const flipUp = spaceBelow < actualMenuHeight + VIEWPORT_PADDING && rect.top > actualMenuHeight;

    const top = flipUp
      ? Math.max(VIEWPORT_PADDING, rect.top - actualMenuHeight - 6)
      : Math.min(viewportHeight - actualMenuHeight - VIEWPORT_PADDING, rect.bottom + 6);

    const left = Math.max(
      VIEWPORT_PADDING,
      Math.min(viewportWidth - MENU_ESTIMATED_WIDTH - VIEWPORT_PADDING, rect.right - MENU_ESTIMATED_WIDTH),
    );

    setCoords({ top, left, flipUp });
  }, [items.length]);

  const closeMenu = useCallback((returnFocus = true) => {
    setIsOpen(false);
    if (returnFocus) {
      triggerRef.current?.focus();
    }
  }, []);

  const openMenu = useCallback(
    (initialIndex = 0) => {
      if (items.length === 0) return;
      setActiveIndex(initialIndex);
      setIsOpen(true);
    },
    [items.length],
  );

  useLayoutEffect(() => {
    if (!isOpen) return;
    computePosition();
  }, [isOpen, computePosition]);

  useEffect(() => {
    if (!isOpen) return;
    const targetBtn = itemRefs.current[activeIndex];
    targetBtn?.focus();
  }, [isOpen, activeIndex]);

  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (menuRef.current?.contains(target) || triggerRef.current?.contains(target)) {
        return;
      }
      closeMenu(true);
    };

    const handleScrollOrResize = () => {
      computePosition();
    };

    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('resize', handleScrollOrResize);
    window.addEventListener('scroll', handleScrollOrResize, true);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('scroll', handleScrollOrResize, true);
    };
  }, [isOpen, closeMenu, computePosition]);

  if (items.length === 0) return null;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label={`More actions for ${personName}`}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-controls={isOpen ? menuId : undefined}
        onClick={() => {
          if (isOpen) {
            closeMenu(true);
          } else {
            openMenu(0);
          }
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            openMenu(0);
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            openMenu(items.length - 1);
          } else if (e.key === 'Escape' && isOpen) {
            e.preventDefault();
            closeMenu(true);
          }
        }}
        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-brand-border bg-white px-2.5 text-brand-text transition hover:bg-brand-beige focus:outline-none focus:ring-2 focus:ring-brand-brown/40"
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 20 20"
          fill="currentColor"
          className="h-4 w-4"
        >
          <circle cx="4" cy="10" r="1.6" />
          <circle cx="10" cy="10" r="1.6" />
          <circle cx="16" cy="10" r="1.6" />
        </svg>
      </button>

      {isOpen
        ? createPortal(
            <div
              ref={menuRef}
              id={menuId}
              role="menu"
              aria-label={`More actions for ${personName}`}
              data-flipped={coords.flipUp ? 'true' : 'false'}
              style={{
                position: 'fixed',
                top: `${coords.top}px`,
                left: `${coords.left}px`,
                width: `${MENU_ESTIMATED_WIDTH}px`,
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.preventDefault();
                  e.stopPropagation();
                  closeMenu(true);
                } else if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setActiveIndex((prev) => (prev + 1) % items.length);
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setActiveIndex((prev) => (prev - 1 + items.length) % items.length);
                } else if (e.key === 'Home') {
                  e.preventDefault();
                  setActiveIndex(0);
                } else if (e.key === 'End') {
                  e.preventDefault();
                  setActiveIndex(items.length - 1);
                } else if (e.key === 'Tab') {
                  closeMenu(false);
                }
              }}
              className="z-50 rounded-2xl border border-brand-border bg-brand-surface p-1.5 shadow-lg"
            >
              {items.map((item, idx) => (
                <div key={item.key}>
                  {item.dividerBefore ? (
                    <div role="separator" className="my-1 border-t border-brand-border" />
                  ) : null}
                  <button
                    ref={(el) => {
                      itemRefs.current[idx] = el;
                    }}
                    type="button"
                    role="menuitem"
                    tabIndex={idx === activeIndex ? 0 : -1}
                    onFocus={() => setActiveIndex(idx)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        e.stopPropagation();
                        closeMenu(false);
                        item.onSelect();
                      }
                    }}
                    onClick={() => {
                      closeMenu(false);
                      item.onSelect();
                    }}
                    className={`flex min-h-[44px] w-full items-center rounded-xl px-3 py-2 text-left text-xs font-semibold transition focus:outline-none focus:ring-2 focus:ring-brand-brown/30 ${
                      item.variant === 'danger'
                        ? 'text-brand-error hover:bg-brand-error/10 focus:bg-brand-error/10'
                        : 'text-brand-text hover:bg-brand-beige focus:bg-brand-beige'
                    }`}
                  >
                    {item.label}
                  </button>
                </div>
              ))}
            </div>,
            document.body,
          )
        : null}
    </>
  );
}

export interface CompactBatchItem {
  id: string;
  name: string;
  code: string;
  type?: BatchType;
}

/**
 * Compact batch chip display for Students ("Active batches") and Teachers ("Assigned batches"):
 * - Shows the first batch as a single truncated chip with ellipsis, full name in `title` tooltip and `aria-label`.
 * - Marks `RANKER` batches with the dark `bg-brand-brown text-brand-surface` style + a `RANKER` badge.
 * - Shows remaining batches as a single `+N` button chip (`min-h-[44px]` touch target area via inline-flex).
 * - Clicking `+N` opens a portal popover (`role="menu"` with `role="menuitem"`, `aria-haspopup="menu"`, `aria-expanded`, flip-up near bottom, Escape/outside-click close with focus return, ArrowUp/ArrowDown navigation).
 */
export function CompactBatchChips({
  personName,
  batches,
  emptyLabel,
}: {
  personName: string;
  batches: CompactBatchItem[];
  emptyLabel: string;
}) {
  const popoverId = useId();
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [coords, setCoords] = useState<{ top: number; left: number; flipUp: boolean }>({
    top: 0,
    left: 0,
    flipUp: false,
  });

  const computePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const popoverWidth = 260;
    const estimatedHeight = Math.max(batches.length * 46 + 24, 120);
    const actualHeight = popoverRef.current?.offsetHeight || estimatedHeight;
    const viewportHeight = window.innerHeight || 800;
    const viewportWidth = window.innerWidth || 1024;

    const spaceBelow = viewportHeight - rect.bottom;
    const flipUp = spaceBelow < actualHeight + VIEWPORT_PADDING && rect.top > actualHeight;

    const top = flipUp
      ? Math.max(VIEWPORT_PADDING, rect.top - actualHeight - 6)
      : Math.min(viewportHeight - actualHeight - VIEWPORT_PADDING, rect.bottom + 6);

    const left = Math.max(
      VIEWPORT_PADDING,
      Math.min(viewportWidth - popoverWidth - VIEWPORT_PADDING, rect.left),
    );

    setCoords({ top, left, flipUp });
  }, [batches.length]);

  const closePopover = useCallback((returnFocus = true) => {
    setIsOpen(false);
    if (returnFocus) {
      triggerRef.current?.focus();
    }
  }, []);

  useLayoutEffect(() => {
    if (!isOpen) return;
    computePosition();
  }, [isOpen, computePosition]);

  useEffect(() => {
    if (!isOpen) return;
    itemRefs.current[activeIndex]?.focus();
  }, [isOpen, activeIndex]);

  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (popoverRef.current?.contains(target) || triggerRef.current?.contains(target)) {
        return;
      }
      closePopover(true);
    };

    const handleScrollOrResize = () => {
      computePosition();
    };

    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('resize', handleScrollOrResize);
    window.addEventListener('scroll', handleScrollOrResize, true);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('scroll', handleScrollOrResize, true);
    };
  }, [isOpen, closePopover, computePosition]);

  if (batches.length === 0) {
    return <span className="text-brand-muted">{emptyLabel}</span>;
  }

  const first = batches[0]!;
  const extraCount = batches.length - 1;
  const firstFullLabel = `${first.name} (${first.code})${first.type === 'RANKER' ? ' • RANKER' : ''}`;

  return (
    <div className="inline-flex max-w-full items-center gap-1.5">
      <span
        title={firstFullLabel}
        aria-label={firstFullLabel}
        className={`inline-flex max-w-[165px] items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${
          first.type === 'RANKER'
            ? 'bg-brand-brown text-brand-surface'
            : 'bg-brand-blue-pale text-brand-text'
        }`}
      >
        <span className="truncate">
          {first.name} ({first.code})
        </span>
        {first.type === 'RANKER' ? (
          <span className="shrink-0 rounded bg-brand-surface/20 px-1 py-0.2 text-[10px] font-bold uppercase tracking-wide">
            Ranker
          </span>
        ) : null}
      </span>

      {extraCount > 0 ? (
        <>
          <button
            ref={triggerRef}
            type="button"
            aria-label={`+${extraCount} more batches for ${personName}`}
            aria-haspopup="menu"
            aria-expanded={isOpen}
            aria-controls={isOpen ? popoverId : undefined}
            onClick={() => {
              if (isOpen) {
                closePopover(true);
              } else {
                setActiveIndex(0);
                setIsOpen(true);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActiveIndex(0);
                setIsOpen(true);
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActiveIndex(batches.length - 1);
                setIsOpen(true);
              } else if (e.key === 'Escape' && isOpen) {
                e.preventDefault();
                closePopover(true);
              }
            }}
            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full border border-brand-border bg-white px-2.5 text-xs font-bold text-brand-brown transition hover:bg-brand-beige focus:outline-none focus:ring-2 focus:ring-brand-brown/40"
          >
            +{extraCount}
          </button>

          {isOpen
            ? createPortal(
                <div
                  ref={popoverRef}
                  id={popoverId}
                  role="menu"
                  aria-label={`All batches for ${personName}`}
                  data-flipped={coords.flipUp ? 'true' : 'false'}
                  style={{
                    position: 'fixed',
                    top: `${coords.top}px`,
                    left: `${coords.left}px`,
                    width: '260px',
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      e.preventDefault();
                      e.stopPropagation();
                      closePopover(true);
                    } else if (e.key === 'ArrowDown') {
                      e.preventDefault();
                      setActiveIndex((prev) => (prev + 1) % batches.length);
                    } else if (e.key === 'ArrowUp') {
                      e.preventDefault();
                      setActiveIndex((prev) => (prev - 1 + batches.length) % batches.length);
                    } else if (e.key === 'Home') {
                      e.preventDefault();
                      setActiveIndex(0);
                    } else if (e.key === 'End') {
                      e.preventDefault();
                      setActiveIndex(batches.length - 1);
                    } else if (e.key === 'Tab') {
                      closePopover(false);
                    }
                  }}
                  className="z-50 rounded-2xl border border-brand-border bg-brand-surface p-2 shadow-lg"
                >
                  <div className="px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-brand-muted">
                    Batches ({batches.length})
                  </div>
                  {batches.map((b, idx) => (
                    <button
                      key={b.id}
                      ref={(el) => {
                        itemRefs.current[idx] = el;
                      }}
                      type="button"
                      role="menuitem"
                      tabIndex={idx === activeIndex ? 0 : -1}
                      onFocus={() => setActiveIndex(idx)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          e.stopPropagation();
                          closePopover(true);
                        }
                      }}
                      onClick={() => closePopover(true)}
                      className="flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs font-semibold text-brand-text transition hover:bg-brand-beige focus:bg-brand-beige focus:outline-none"
                    >
                      <span className="truncate">
                        {b.name} ({b.code})
                      </span>
                      {b.type === 'RANKER' ? (
                        <span className="shrink-0 rounded-full bg-brand-brown px-2 py-0.5 text-[10px] font-bold uppercase text-brand-surface">
                          Ranker
                        </span>
                      ) : null}
                    </button>
                  ))}
                </div>,
                document.body,
              )
            : null}
        </>
      ) : null}
    </div>
  );
}
