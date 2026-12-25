import { useEffect } from 'react';

let activeLockCount = 0;

function syncDocumentOverflow(): void {
  if (typeof document === 'undefined') return;
  if (activeLockCount > 0) {
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
  } else {
    document.documentElement.style.overflow = '';
    document.body.style.overflow = '';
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
