/// <reference types="vite/client" />

declare module 'virtual:varkyro-firebase-config' {
  import type { FirebaseOptions } from 'firebase/app';
  const config: FirebaseOptions | null;
  export default config;
}
