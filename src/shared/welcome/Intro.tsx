import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Bell, CalendarClock, Download, EllipsisVertical, Eye, Hand, House, Lock, MoonStar, Mouse, PanelLeft, Pointer, Share, Sun, UserPlus, Users, type LucideIcon } from 'lucide-react';
import { useLocation } from 'react-router';
import { reportError, toUserMessage } from '@/shared/errors/errors';
import { readPendingInvite } from '@/shared/household/invitations';
import { t } from '@/shared/i18n';
import { device } from '@/shared/lib/device';
import { useIsApp } from '@/shared/lib/useMediaQuery';
import { cn } from '@/shared/lib/utils';
import { useLayout } from '@/shared/modules/LayoutProvider';
import { useInstall } from '@/shared/pwa/install';
import { isAppleMobile, isStandalone } from '@/shared/pwa/platform';
import { hasShared } from '@/shared/pwa/shareTarget';
import { pushState, turnPushOn } from '@/shared/push/push';
import { useData } from '@/shared/sync/DataProvider';
import { TransportError } from '@/shared/sync/types';
import { Button } from '@/shared/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/shared/ui/dialog';
import { isIntroDue } from './news';
import { useAccountCreated } from './useNews';

/** Beim ersten Öffnen der Startseite, nur für neue Konten. Nie über einem Ziel, zu dem es gleich weitergeht (Einladung, geteilter Link). */
export function FirstIntro() {
  const { layout, change } = useLayout();
  const createdAt = useAccountCreated();
  const overlay = (useLocation().state as { overlay?: string } | null)?.overlay;
  const due = isIntroDue(createdAt, layout) && !overlay && !readPendingInvite() && !hasShared();
  return <Intro open={due} onClose={() => change(() => ({ introDone: true }))} />;
}

export function Intro({ open, onClose, ownStep }: { open: boolean; onClose: () => void; ownStep?: boolean }) {
  const isApp = useIsApp();
  const [step, setStep] = useState(0);
  useLayoutEffect(() => {
    if (open) setStep(0);
  }, [open]);
  return (
    // Zurück-Taste und Esc blättern zurück, erst auf der ersten Seite schließen sie
    <Dialog ownStep={ownStep} open={open} onOpenChange={(next) => !next && (step > 0 ? setStep(step - 1) : onClose())}>
      <DialogContent
        // Blendet Meldungen aus, solange sie offen ist (globals.css)
        data-intro
        showCloseButton={false}
        onInteractOutside={(event) => event.preventDefault()}
        onOpenAutoFocus={(event) => event.preventDefault()}
        className={cn(
          'flex flex-col gap-0 bg-background',
          isApp
            ? 'inset-0 h-auto w-full max-w-none translate-x-0 translate-y-0 rounded-none px-5 pt-[calc(env(safe-area-inset-top)+12px)] pb-[calc(env(safe-area-inset-bottom)+20px)] ring-0 sm:max-w-none'
            : 'h-[min(680px,calc(100dvh-2rem))] sm:max-w-lg',
        )}
      >
        <Pages step={step} setStep={setStep} onClose={onClose} />
      </DialogContent>
    </Dialog>
  );
}

type PageId = 'install' | 'welcome' | 'home' | 'push';
type Point = { icon: LucideIcon; title: string; text: string };

/** Ein Doppeltipp soll keine Seite überspringen: Der Knopf liegt auf jeder an derselben Stelle */
const SETTLE_MS = 400;

function Pages({ step, setStep, onClose }: { step: number; setStep: (step: number) => void; onClose: () => void }) {
  const { userId, households, householdId } = useData();
  const isApp = useIsApp();
  // Einmal beim Öffnen festgelegt: Sonst spränge die Seite weg, sobald installiert oder eingeschaltet ist
  const [pages] = useState<PageId[]>(() => [
    ...(device() !== 'pc' && !isStandalone() ? (['install'] as const) : []),
    'welcome',
    'home',
    ...(pushState(userId).state === 'off' ? (['push'] as const) : []),
  ]);
  const [installed, setInstalled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const install = useInstall();
  const page = pages[step]!;
  const last = step === pages.length - 1;

  // Auch fürs Vorlesen: Jede Seite beginnt bei ihrer Überschrift
  const heading = useRef<HTMLHeadingElement>(null);
  const shownAt = useRef(0);
  useEffect(() => {
    shownAt.current = performance.now();
    setProblem(null);
    heading.current?.focus();
  }, [step, installed]);
  const here = useRef(false);
  useEffect(() => {
    here.current = true;
    return () => void (here.current = false);
  }, []);

  const next = () => {
    if (performance.now() - shownAt.current < SETTLE_MS) return;
    if (last) onClose();
    else setStep(step + 1);
  };
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setProblem(null);
    try {
      await action();
    } catch (error) {
      reportError(error, 'Einführung');
      setProblem(error instanceof TransportError ? t(error.kind === 'offline' ? 'push.error.offline' : 'push.error.server') : toUserMessage(error));
    }
    setBusy(false);
  };
  const turnOn = () =>
    run(async () => {
      await turnPushOn(userId);
      const { state } = pushState(userId);
      // Inzwischen übersprungen: nicht ein zweites Mal schließen
      if (state === 'on' && here.current) onClose();
      if (state === 'blocked') setProblem(t('push.blocked.text'));
    });

  const active = households.find((h) => h.id === householdId);
  const shared = active && !active.personal ? active : households.find((h) => !h.personal);
  const guest = shared?.role === 'guest';
  const own: Point = { icon: House, title: t('intro.own'), text: t('intro.own.text') };

  let icon: LucideIcon;
  let title: string;
  let text: string;
  let points: Point[] = [];
  let main: { label: string; onClick: () => void } | null = null;
  let other: { label: string; onClick: () => void } | null = null;
  if (page === 'install') {
    icon = Download;
    if (installed) {
      title = t('intro.installed.title');
      text = t('intro.installed.text');
      other = { label: t('intro.installed.stay'), onClick: next };
    } else {
      title = t('intro.install.title');
      text = t('intro.install.text');
      other = { label: t('intro.install.later'), onClick: next };
      if (install) main = { label: t('intro.install.action'), onClick: () => void run(async () => setInstalled(await install())) };
      else if (isAppleMobile(navigator.userAgent, navigator.maxTouchPoints))
        points = [
          { icon: Share, title: t('intro.install.share'), text: t('intro.install.share.text') },
          { icon: House, title: t('intro.install.home'), text: t('intro.install.home.text') },
        ];
      else
        points = [
          { icon: EllipsisVertical, title: t('intro.install.menu'), text: t('intro.install.menu.text') },
          { icon: Download, title: t('intro.install.add'), text: t('intro.install.add.text') },
        ];
    }
  } else if (page === 'welcome') {
    icon = shared ? Users : House;
    title = shared ? t('intro.welcome.shared', { name: shared.name }) : t('intro.welcome.alone');
    text = t(shared ? (guest ? 'intro.welcome.guest' : 'intro.welcome.member') : 'intro.welcome.alone.text');
    points = !shared
      ? [{ ...own, icon: Lock }, { icon: UserPlus, title: t('intro.invite'), text: t('intro.invite.text') }]
      : guest
        ? [{ icon: Eye, title: t('intro.shared'), text: t('intro.shared.guest') }, own]
        : [{ icon: Eye, title: t('intro.shared'), text: t('intro.shared.text') }, { icon: Lock, title: t('intro.private'), text: t('intro.private.text') }, own];
  } else if (page === 'home') {
    icon = House;
    title = t('intro.home.title');
    text = t('intro.home.text');
    points = isApp
      ? [
          { icon: Pointer, title: t('intro.tap'), text: t('intro.tap.text') },
          { icon: Hand, title: t('intro.hold'), text: t('intro.hold.text') },
          { icon: House, title: t('intro.house'), text: t('intro.house.text') },
        ]
      : [
          { icon: Mouse, title: t('intro.click'), text: t('intro.click.text') },
          { icon: PanelLeft, title: t('intro.side'), text: t('intro.side.text') },
          { icon: Hand, title: t('intro.arrange'), text: t('intro.arrange.text') },
        ];
  } else {
    icon = Bell;
    title = t('intro.push.title');
    text = t('intro.push.text');
    points = [
      { icon: Sun, title: t('intro.push.day'), text: t('intro.push.day.text') },
      { icon: CalendarClock, title: t('intro.push.reminder'), text: t('intro.push.reminder.text') },
      { icon: MoonStar, title: t('intro.push.quiet'), text: t('intro.push.quiet.text') },
    ];
    main = { label: t('intro.push.on'), onClick: () => void turnOn() };
    other = { label: t('intro.push.later'), onClick: next };
  }
  if (!main && !other) main = { label: t(last ? 'intro.done' : 'intro.next'), onClick: next };
  const Icon = icon;

  return (
    <>
      <Button variant="ghost" className="-mr-2 self-end text-muted-foreground" onClick={onClose}>
        {t('intro.skip')}
      </Button>
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain">
        {/* Passt alles, steht es in der Mitte; sonst lässt es sich scrollen */}
        <div className="mx-auto my-auto w-full max-w-md py-6">
          <span className="mb-5 flex size-[72px] items-center justify-center rounded-[20px] bg-secondary text-primary">
            <Icon aria-hidden className="size-8" />
          </span>
          <DialogTitle ref={heading} tabIndex={-1} className="text-[22px] [overflow-wrap:anywhere] outline-none">
            {title}
          </DialogTitle>
          <DialogDescription className="mt-2 text-base">{text}</DialogDescription>
          {points.length ? (
            <ul className="mt-7 flex flex-col gap-5">
              {points.map((point) => (
                <li key={point.title} className="flex gap-3.5">
                  <point.icon aria-hidden className="mt-0.5 size-5 shrink-0 text-primary" />
                  <div className="min-w-0">
                    <p className="font-semibold">{point.title}</p>
                    <p className="text-sm text-muted-foreground">{point.text}</p>
                  </div>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      </div>
      <div className="mx-auto flex w-full max-w-md flex-col gap-2 pt-3">
        {problem ? (
          <p role="alert" className="pb-2 text-sm text-destructive">
            {problem}
          </p>
        ) : null}
        {pages.length > 1 ? (
          <div role="img" aria-label={t('intro.page', { page: step + 1, count: pages.length })} className="mb-3 flex justify-center gap-2">
            {pages.map((id, i) => (
              <span key={id} className={cn('h-2 rounded-full', i === step ? 'w-[22px] bg-primary' : 'w-2 bg-input')} />
            ))}
          </div>
        ) : null}
        {main ? (
          <Button size="lg" disabled={busy} onClick={main.onClick}>
            {main.label}
          </Button>
        ) : null}
        {other ? (
          <Button size="lg" variant={main ? 'ghost' : 'secondary'} disabled={busy} onClick={other.onClick}>
            {other.label}
          </Button>
        ) : null}
      </div>
    </>
  );
}
