import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';
import '@fontsource/cormorant-garamond/400-italic.css';
import '@fontsource/cormorant-garamond/600-italic.css';
import '@fontsource/jetbrains-mono/500.css';
import '@fontsource/noto-serif-sc/400.css';
import '@fontsource/noto-serif-sc/700.css';
import 'leaflet/dist/leaflet.css';
import 'lxgw-wenkai-webfont/lxgwwenkai-regular.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import { installNonInputSelectionGuard } from './state/scroll-lock';
import './styles/liquid-glass.css';
import './styles/animations.css';
import './styles/components.css';

if (typeof document !== 'undefined') {
  installNonInputSelectionGuard(document);
}

if (typeof window !== 'undefined' && Capacitor.isNativePlatform()) {
  void StatusBar.setOverlaysWebView({ overlay: true }).catch(() => undefined);
  void StatusBar.setStyle({ style: Style.Dark }).catch(() => undefined);
  void StatusBar.setBackgroundColor({ color: '#00000000' }).catch(() => undefined);
}

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    </StrictMode>
  );
}
