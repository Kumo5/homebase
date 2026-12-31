import { CirclePlay, ExternalLink, Globe } from 'lucide-react';
import { isYouTube, siteName } from '@/shared/lib/links';

/** Link, der allein in einer Zeile steht. Nichts wird von der Seite geladen: Sonst erführe sie schon beim Ansehen, wer die Notiz liest. */
export function LinkCard({ href, text }: { href: string; text: string }) {
  const Icon = isYouTube(href) ? CirclePlay : Globe;
  const site = siteName(href);
  // Die Adresse selbst als Text: oben der Name der Seite, darunter die ganze Adresse
  const bare = /^(?:https?:\/\/|www\.)/i.test(text.trim());
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      data-link-card
      className="flex min-h-15 items-center gap-3 rounded-2xl border border-border bg-card px-4 py-3 text-foreground transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
    >
      <Icon aria-hidden className="size-6 shrink-0 text-mod-notes" />
      <span className="min-w-0 flex-1">
        <span className="block leading-snug font-semibold">{bare ? site : text}</span>
        <span className="line-clamp-2 text-sm leading-snug font-normal text-muted-foreground">{bare ? text.replace(/^https?:\/\//i, '') : site}</span>
      </span>
      <ExternalLink aria-hidden className="size-4 shrink-0 text-muted-foreground" />
    </a>
  );
}
