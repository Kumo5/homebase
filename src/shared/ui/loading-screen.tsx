import { LoaderCircle } from 'lucide-react';

/** Ganzseitige Ladeanzeige (z. B. während der Haushalt beim ersten Login eingerichtet wird). */
export function LoadingScreen({ label }: { label: string }) {
  return (
    <div role="status" className="flex min-h-dvh flex-col items-center justify-center gap-3 px-6 text-muted-foreground">
      <LoaderCircle className="size-7 animate-spin text-primary motion-reduce:animate-none" aria-hidden />
      <p>{label}</p>
    </div>
  );
}
