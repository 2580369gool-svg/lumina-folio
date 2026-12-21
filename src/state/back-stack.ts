import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { useEffect, useRef } from 'react';

type BackHandler = () => void;

const stack: { id: number; handler: BackHandler }[] = [];
let nextId = 1;
let listenerInstalled = false;

/**
 * ColorOS 17 side-swipe "back" fires the Android back event. Without this, the gesture would
 * close the whole app from inside the viewer. Overlays register here; the top-most closes first.
 */
export function installGlobalBackListener(): void {
  if (listenerInstalled) return;
  if (typeof window === 'undefined' || !Capacitor.isNativePlatform()) return;
  listenerInstalled = true;
  void CapacitorApp.addListener('backButton', () => {
    const top = stack[stack.length - 1];
    if (top) {
      top.handler();
    } else {
      void CapacitorApp.minimizeApp();
    }
  });
}

export function useBackHandler(active: boolean, handler: BackHandler): void {
  const handlerRef = useRef(handler);
  handlerRef.current = handler;

  useEffect(() => {
    if (!active) return;
    const id = nextId++;
    stack.push({ id, handler: () => handlerRef.current() });
    return () => {
      const idx = stack.findIndex((e) => e.id === id);
      if (idx >= 0) stack.splice(idx, 1);
    };
  }, [active]);
}
