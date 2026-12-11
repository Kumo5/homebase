import { defineConfig, minimal2023Preset } from '@vite-pwa/assets-generator/config';

// Erzeugt alle App-Icons aus public/logo.svg. Aufruf: npm run icons
// Die erzeugten PNG-Dateien liegen danach in public/ und werden mit eingecheckt.
const salbei = '#4F6B55';

export default defineConfig({
  headLinkOptions: { preset: '2023' },
  preset: {
    ...minimal2023Preset,
    maskable: {
      ...minimal2023Preset.maskable,
      padding: 0.25,
      resizeOptions: { background: salbei, fit: 'contain' },
    },
    apple: {
      ...minimal2023Preset.apple,
      padding: 0.2,
      resizeOptions: { background: salbei, fit: 'contain' },
    },
  },
  images: ['public/logo.svg'],
});
