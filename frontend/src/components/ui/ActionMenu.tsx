import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import type {
  AssessmentStatus,
  AssessmentType,
  BatchStatus,
  BatchType,
  ClassStatus,
  ClassType,
  CourseStatus,
  UserStatus,
} from '../../lib/api/types';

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
  /** Optional custom accessible label for the trigger button and menu (defaults to `More actions for ${personName}`). */
  triggerAriaLabel?: string;
  /** Optional custom trigger content (e.g. student initials); defaults to the three-dot icon. */
  triggerContent?: ReactNode;
  /** Optional custom className for the trigger button. */
  triggerClassName?: string;
  /** Optional non-clickable header rendered at the top of the menu before a divider. */
  header?: ReactNode;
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
 * Helper that builds the ordered row action menu items for Batches:
 * Order: Edit -> Complete (when not COMPLETED and not ARCHIVED) -> Deactivate (when ACTIVE) or Activate (when not ACTIVE) -> (divider) -> Archive (danger, when not ARCHIVED).
 */
export function buildBatchActionMenuItems(opts: {
  status: BatchStatus;
  onEdit: () => void;
  onComplete: () => void;
  onActivate: () => void;
  onDeactivate: () => void;
  onArchive: () => void;
}): ActionMenuItem[] {
  const items: ActionMenuItem[] = [
    {
      key: 'edit',
      label: 'Edit',
      onSelect: opts.onEdit,
    },
  ];

  if (opts.status !== 'COMPLETED' && opts.status !== 'ARCHIVED') {
    items.push({
      key: 'complete',
      label: 'Complete',
      onSelect: opts.onComplete,
    });
  }

  if (opts.status === 'ACTIVE') {
    items.push({
      key: 'deactivate',
      label: 'Deactivate',
      onSelect: opts.onDeactivate,
    });
  } else {
    items.push({
      key: 'activate',
      label: 'Activate',
      onSelect: opts.onActivate,
    });
  }

  if (opts.status !== 'ARCHIVED') {
    items.push({
      key: 'archive',
      label: 'Archive',
      variant: 'danger',
      dividerBefore: true,
      onSelect: opts.onArchive,
    });
  }

  return items;
}

/**
 * Helper that builds the ordered row action menu items for Courses (where "Edit" is the visible primary button):
 * Order: Complete (when not COMPLETED and not ARCHIVED) -> Deactivate (when ACTIVE) or Activate (when not ACTIVE) -> (divider) -> Archive (danger, when not ARCHIVED).
 */
export function buildCourseActionMenuItems(opts: {
  status: CourseStatus;
  onComplete: () => void;
  onActivate: () => void;
  onDeactivate: () => void;
  onArchive: () => void;
}): ActionMenuItem[] {
  const items: ActionMenuItem[] = [];

  if (opts.status !== 'COMPLETED' && opts.status !== 'ARCHIVED') {
    items.push({
      key: 'complete',
      label: 'Complete',
      onSelect: opts.onComplete,
    });
  }

  if (opts.status === 'ACTIVE') {
    items.push({
      key: 'deactivate',
      label: 'Deactivate',
      onSelect: opts.onDeactivate,
    });
  } else {
    items.push({
      key: 'activate',
      label: 'Activate',
      onSelect: opts.onActivate,
    });
  }

  if (opts.status !== 'ARCHIVED') {
    items.push({
      key: 'archive',
      label: 'Archive',
      variant: 'danger',
      dividerBefore: items.length > 0,
      onSelect: opts.onArchive,
    });
  }

  return items;
}

/**
 * Helper that builds the ordered row action menu items for Admin/Teacher Classes:
 * - Visible primary action is state-driven:
 *   - SCHEDULED and published (LIVE): "Go Live" (or "Mark Completed" for OFFLINE)
 *   - SCHEDULED and draft (!isPublished): "Publish" / "Publish to Students"
 *   - LIVE: "End Class"
 *   - COMPLETED: "Attendance"
 * - Everything else that is valid for the class state goes in the ActionMenu so "Attendance" is always reachable in every state where it is allowed today.
 */
export function buildClassActionMenuItems(opts: {
  classType: ClassType;
  status: ClassStatus;
  isPublished: boolean;
  publishLabel?: string;
  unpublishLabel?: string;
  onGoLive?: () => void;
  onMarkCompleted?: () => void;
  onPublishRecording?: () => void;
  onAttendance: () => void;
  onViewJoins?: () => void;
  onTogglePublish: () => void;
}): ActionMenuItem[] {
  const items: ActionMenuItem[] = [];
  const pubLabel = opts.publishLabel ?? 'Publish';
  const unpubLabel = opts.unpublishLabel ?? 'Unpublish';

  // When SCHEDULED and draft (!isPublished), "Publish" is the primary visible button,
  // so Go Live / Mark Completed moves into the menu.
  if (opts.status === 'SCHEDULED' && !opts.isPublished) {
    if (opts.classType === 'LIVE' && opts.onGoLive) {
      items.push({
        key: 'go-live',
        label: 'Go Live',
        onSelect: opts.onGoLive,
      });
    } else if (opts.classType === 'OFFLINE' && opts.onMarkCompleted) {
      items.push({
        key: 'mark-completed',
        label: 'Mark Completed',
        onSelect: opts.onMarkCompleted,
      });
    }
  }

  // Keep "Attendance" reachable in every state where it is allowed today
  // (when status === 'COMPLETED', "Attendance" is already the primary visible button on the row).
  if (opts.status !== 'COMPLETED') {
    items.push({
      key: 'attendance',
      label: 'Attendance',
      onSelect: opts.onAttendance,
    });
  }

  if (opts.classType === 'LIVE' && opts.status === 'COMPLETED' && opts.onPublishRecording) {
    items.push({
      key: 'publish-recording',
      label: 'Publish Recording',
      onSelect: opts.onPublishRecording,
    });
  }

  if (opts.classType === 'LIVE' && opts.onViewJoins) {
    items.push({
      key: 'view-joins',
      label: 'View Joins',
      onSelect: opts.onViewJoins,
    });
  }

  // When SCHEDULED and draft, "Publish" is already the primary visible button on the row.
  if (!(opts.status === 'SCHEDULED' && !opts.isPublished)) {
    items.push({
      key: 'toggle-publish',
      label: opts.isPublished ? unpubLabel : pubLabel,
      onSelect: opts.onTogglePublish,
    });
  }

  return items;
}

/**
 * Helper that builds the ordered row action menu items for Staff Assessments (Admin & Teacher Tests & Quizzes):
 * - Visible primary action is state-driven:
 *   - DRAFT: "Questions"
 *   - PUBLISHED / CLOSED: "Results"
 * - ActionMenu lists the remaining valid actions for the row's state:
 *   - When DRAFT: "Publish" and "Results"
 *   - When PUBLISHED / CLOSED: "Questions", and (if TEST/SUBJECTIVE and !resultsPublished) "Publish Results".
 */
export function buildAssessmentActionMenuItems(opts: {
  type: AssessmentType;
  status: AssessmentStatus;
  resultsPublished: boolean;
  onQuestions: () => void;
  onResults: () => void;
  onPublish: () => void;
  onPublishResults: () => void;
}): ActionMenuItem[] {
  const items: ActionMenuItem[] = [];

  if (opts.status === 'DRAFT') {
    items.push({
      key: 'publish',
      label: 'Publish',
      onSelect: opts.onPublish,
    });
    items.push({
      key: 'results',
      label: 'Results',
      onSelect: opts.onResults,
    });
  } else {
    items.push({
      key: 'questions',
      label: 'Questions',
      onSelect: opts.onQuestions,
    });
    if ((opts.type === 'TEST' || opts.type === 'SUBJECTIVE') && !opts.resultsPublished) {
      items.push({
        key: 'publish-results',
        label: 'Publish Results',
        onSelect: opts.onPublishResults,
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
export function ActionMenu({
  personName,
  items,
  triggerAriaLabel,
  triggerContent,
  triggerClassName,
  header,
}: ActionMenuProps) {
  const menuId = useId();
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const resolvedAriaLabel = triggerAriaLabel ?? `More actions for ${personName}`;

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
    const headerExtra = header ? 56 : 0;
    const estimatedMenuHeight = Math.max(items.length * 46 + 20 + headerExtra, 120);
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
  }, [items.length, header]);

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
        aria-label={resolvedAriaLabel}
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
        className={
          triggerClassName ??
          'inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-brand-border bg-white px-2.5 text-brand-text transition hover:bg-brand-beige focus:outline-none focus:ring-2 focus:ring-brand-brown/40'
        }
      >
        {triggerContent ?? (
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
        )}
      </button>

      {isOpen
        ? createPortal(
            <div
              ref={menuRef}
              id={menuId}
              role="menu"
              aria-label={resolvedAriaLabel}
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
              {header ? (
                <>
                  <div role="presentation" className="px-3 py-2 text-left text-xs">
                    {header}
                  </div>
                  <div role="separator" className="my-1 border-t border-brand-border" />
                </>
              ) : null}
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
  code?: string;
  type?: BatchType;
}

/**
 * Compact chip display for Batches ("Active batches", "Assigned batches", "Linked batches"),
 * Courses, and Teachers:
 * - Shows the first item as a single truncated chip with ellipsis, full name in `title` tooltip and `aria-label`.
 * - Marks `RANKER` batches with the dark `bg-brand-brown text-brand-surface` style + a `RANKER` badge.
 * - Shows remaining items as a single `+N` button chip (`min-h-[44px]` touch target area via inline-flex).
 * - Clicking `+N` opens a portal popover (`role="menu"` with `role="menuitem"`, `aria-haspopup="menu"`, `aria-expanded`, flip-up near bottom, Escape/outside-click close with focus return, ArrowUp/ArrowDown navigation).
 */
export function CompactBatchChips({
  personName,
  batches,
  emptyLabel,
  itemNoun = 'batches',
  popoverHeading = 'Batches',
}: {
  personName: string;
  batches: CompactBatchItem[];
  emptyLabel: string;
  itemNoun?: string;
  popoverHeading?: string;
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
  const firstBaseText = first.code ? `${first.name} (${first.code})` : first.name;
  const firstFullLabel = `${firstBaseText}${first.type === 'RANKER' ? ' • RANKER' : ''}`;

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
        <span className="truncate">{firstBaseText}</span>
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
            aria-label={`+${extraCount} more ${itemNoun} for ${personName}`}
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
                  aria-label={`All ${itemNoun} for ${personName}`}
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
                    {popoverHeading} ({batches.length})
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
                        {b.code ? `${b.name} (${b.code})` : b.name}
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
