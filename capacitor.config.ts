import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.luminafolio.gallery',
  appName: '流光影集',
  webDir: 'dist',
  backgroundColor: '#07080C',
  android: {
    backgroundColor: '#07080C',
    allowMixedContent: false,
    webContentsDebuggingEnabled: false,
  },
};

export default config;
