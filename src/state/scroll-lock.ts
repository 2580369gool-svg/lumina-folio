import { useEffect } from 'react';

let activeLockCount = 0;

function syncDocumentOverflow(): void {
  if (typeof document === 'undefined') return;
  // Lock root viewport only; never set overflow:hidden on body or it breaks position:sticky headers!
  if (activeLockCount > 0) {
    document.documentElement.style.overflow = 'hidden';
    document.documentElement.style.overscrollBehavior = 'none';
  } else {
    document.documentElement.style.overflow = '';
    document.documentElement.style.overscrollBehavior = '';
  }
}

export function getScrollLockCount(): number {
  return activeLockCount;
}

export function resetScrollLockForTests(): void {
  activeLockCount = 0;
  syncDocumentOverflow();
}

/**
 * Reference-counted modal/overlay scroll lock.
 * Keeps underlying gallery completely frozen even across nested sheets/confirm modals.
 */
export function useScrollLock(locked: boolean): void {
  useEffect(() => {
    if (!locked) return;
    activeLockCount += 1;
    syncDocumentOverflow();
    return () => {
      activeLockCount = Math.max(0, activeLockCount - 1);
      syncDocumentOverflow();
    };
  }, [locked]);
}

function isEditableSelectionTarget(target: EventTarget | null): boolean {
  const el =
    target instanceof Element
      ? target
      : typeof Node !== 'undefined' && target instanceof Node
        ? target.parentElement
        : null;
  if (!el) return false;
  return Boolean(
    el.closest('input, textarea, select, [contenteditable="true"], .selectable-text')
  );
}

/**
 * Suppresses Android WebView long-press Copy/Cut/Share action bars on non-input UI text.
 */
export function installNonInputSelectionGuard(doc: Document = document): () => void {
  const onContextMenu = (e: Event) => {
    if (!isEditableSelectionTarget(e.target)) {
      e.preventDefault();
    }
  };
  const onSelectStart = (e: Event) => {
    if (!isEditableSelectionTarget(e.target)) {
      e.preventDefault();
    }
  };

  doc.addEventListener('contextmenu', onContextMenu);
  doc.addEventListener('selectstart', onSelectStart);

  return () => {
    doc.removeEventListener('contextmenu', onContextMenu);
    doc.removeEventListener('selectstart', onSelectStart);
  };
}
