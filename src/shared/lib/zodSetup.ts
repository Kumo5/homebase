import { z } from 'zod';

// zod probiert sonst beim ersten Prüfen, ob es Code erzeugen darf (new Function). Die Content-Security-Policy (csp.ts)
// verbietet das und meldet jeden Versuch als Verstoß. Muss als Erstes geladen werden (main.tsx).
z.config({ jitless: true });
