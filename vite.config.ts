import { defineConfig, type Plugin } from 'vite';
import basicSsl from '@vitejs/plugin-basic-ssl';

/**
 * The page handles live camera frames, so the browser itself enforces that
 * nothing is sent anywhere: the only external host allowed is the one that
 * serves the face model.
 */
function contentSecurityPolicy(dev: boolean): Plugin {
  const policy = [
    "default-src 'self'",
    "script-src 'self' 'wasm-unsafe-eval'",
    "worker-src 'self' blob:",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "media-src 'self' blob: mediastream:",
    `connect-src 'self' https://storage.googleapis.com${dev ? ' ws: wss:' : ''}`,
  ].join('; ');
  return {
    name: 'csp',
    transformIndexHtml: () => [
      {
        tag: 'meta',
        attrs: { 'http-equiv': 'Content-Security-Policy', content: policy },
        injectTo: 'head-prepend',
      },
    ],
  };
}

export default defineConfig(({ command, mode }) => ({
  base: './',
  // Phones only expose the camera over HTTPS, hence the self-signed certificate.
  plugins: [contentSecurityPolicy(command === 'serve'), mode === 'phone' && basicSsl()],
  build: { target: 'es2022', assetsInlineLimit: 0 },
  worker: { format: 'es' },
}));
