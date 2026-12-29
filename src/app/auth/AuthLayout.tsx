import type { ReactNode } from 'react';
import { Logo } from '@/app/layout/Logo';

/** Rahmen der Seiten vor der Anmeldung: Logo, Überschrift, ein Satz, darunter der Inhalt */
export function AuthLayout({ title, intro, children }: { title: string; intro?: string | null; children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-background px-4 pt-[calc(env(safe-area-inset-top)+16px)] pb-10">
      <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-8 py-8">
        <div className="flex flex-col gap-4">
          <Logo className="size-14" />
          <div>
            <h1 className="text-[26px] leading-tight font-bold tracking-[-0.015em]">{title}</h1>
            {intro ? <p className="pt-1 text-muted-foreground [overflow-wrap:anywhere]">{intro}</p> : null}
          </div>
        </div>
        {children}
      </main>
    </div>
  );
}

/** Fehler über dem Knopf eines Formulars */
export function FormError({ children }: { children: string | null }) {
  return children ? (
    <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2.5 text-[15px] text-destructive">
      {children}
    </p>
  ) : null;
}
