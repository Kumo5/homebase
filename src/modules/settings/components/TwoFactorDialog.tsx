import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Copy, ExternalLink, Smartphone } from 'lucide-react';
import { authErrorMessage } from '@/shared/auth/auth';
import { CodeField } from '@/shared/auth/CodeField';
import { codeSchema, fieldErrors } from '@/shared/auth/schemas';
import {
  listAuthenticators,
  removeAuthenticator,
  startEnrollment,
  type Authenticator,
  type Enrollment,
} from '@/shared/auth/secondFactor';
import { t } from '@/shared/i18n';
import { useLeaveUnsaved, useUnsaved } from '@/shared/lib/unsaved';
import { useData } from '@/shared/sync/DataProvider';
import { Button } from '@/shared/ui/button';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/shared/ui/dialog';
import { FormField } from '@/shared/ui/form-field';

const NAME_MAX = 40;

type Step =
  | { kind: 'list' }
  | { kind: 'add' }
  | { kind: 'scan'; enrollment: Enrollment }
  | { kind: 'remove'; item: Authenticator }
  | { kind: 'done'; removed: boolean };

/**
 * „Zwei-Faktor-Anmeldung“: Authenticator-Apps ansehen, einrichten, entfernen. Einrichten und Entfernen verlangen das
 * Passwort, damit niemand am entsperrten Handy das Konto absperren oder den Schutz abschalten kann.
 */
export function TwoFactorDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open={open} locked={busy} onOpenChange={onOpenChange}>
      <DialogContent showCloseButton={false} className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
        {open ? <Flow busy={busy} setBusy={setBusy} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function Flow({ busy, setBusy }: { busy: boolean; setBusy: (busy: boolean) => void }) {
  const id = useId();
  const { email } = useData();
  const [items, setItems] = useState<Authenticator[] | null>(null);
  const [step, setStep] = useState<Step>({ kind: 'list' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [typed, setTyped] = useState(false);
  const leave = useLeaveUnsaved();
  // Beim Bestätigen ist die App im Handy schon eingerichtet: Auch ohne Getipptes ginge etwas verloren
  useUnsaved(step.kind === 'list' || step.kind === 'done' ? null : false, typed || step.kind === 'scan');
  const noteTyped = (event: FormEvent<HTMLFormElement>) =>
    setTyped([...event.currentTarget.querySelectorAll('input')].some((field) => field.value !== field.defaultValue));

  const load = useCallback(async () => {
    setProblem(null);
    try {
      setItems(await listAuthenticators());
    } catch (error) {
      setProblem(authErrorMessage(error));
    }
  }, []);
  useEffect(() => void load(), [load]);

  // Dialog mitten im Einrichten geschlossen: den unbestätigten Rest wieder entfernen
  const open = useRef<Enrollment | null>(null);
  useEffect(() => () => open.current?.cancel(), []);

  function go(next: Step) {
    setErrors({});
    setProblem(null);
    setTyped(false);
    setStep(next);
  }

  async function run(work: () => Promise<void>) {
    if (busy) return;
    setErrors({});
    setProblem(null);
    setBusy(true);
    try {
      await work();
    } catch (error) {
      const code = (error as { code?: unknown } | null)?.code;
      if (code === 'invalid_credentials') setErrors({ password: t('twoFactor.wrongPassword') });
      else if (code === 'mfa_verification_failed') setErrors({ code: authErrorMessage(error) });
      else if (code === 'mfa_factor_name_conflict') setErrors({ name: authErrorMessage(error) });
      else setProblem(authErrorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  function onAdd(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const password = String(data.get('password') ?? '');
    const name = String(data.get('name') ?? '').trim();
    if (!password || !name) {
      return setErrors({ ...(password ? {} : { password: t('validation.required') }), ...(name ? {} : { name: t('validation.required') }) });
    }
    void run(async () => {
      const enrollment = await startEnrollment(email ?? '', password, name);
      open.current = enrollment;
      go({ kind: 'scan', enrollment });
    });
  }

  function onConfirm(event: FormEvent<HTMLFormElement>, enrollment: Enrollment) {
    event.preventDefault();
    const result = codeSchema.safeParse(Object.fromEntries(new FormData(event.currentTarget)));
    if (!result.success) return setErrors(fieldErrors(result.error));
    void run(async () => {
      await enrollment.confirm(result.data.code);
      open.current = null;
      go({ kind: 'done', removed: false });
    });
  }

  function onRemove(event: FormEvent<HTMLFormElement>, item: Authenticator) {
    event.preventDefault();
    const password = String(new FormData(event.currentTarget).get('password') ?? '');
    if (!password) return setErrors({ password: t('validation.required') });
    void run(async () => {
      await removeAuthenticator(email ?? '', password, item.id);
      go({ kind: 'done', removed: true });
    });
  }

  const passwordField = (
    <>
      {/* damit Passwort-Manager das richtige Konto vorschlagen */}
      <input type="text" name="username" autoComplete="username" value={email ?? ''} readOnly hidden />
      <FormField id={`${id}-password`} name="password" type="password" autoComplete="current-password" label={t('auth.password')} error={errors.password} readOnly={busy} />
    </>
  );
  const alert = problem ? (
    <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2.5 text-[15px] text-destructive">
      {problem}
    </p>
  ) : null;
  const back = (
    <Button type="button" variant="outline" disabled={busy} onClick={() => leave(() => go({ kind: 'list' }))}>
      {t('common.cancel')}
    </Button>
  );

  if (step.kind === 'add') {
    return (
      <form key="add" noValidate onSubmit={onAdd} onChange={noteTyped} className="flex min-w-0 flex-col gap-5" aria-busy={busy}>
        <Head title={t('twoFactor.add.title')}>{t('twoFactor.add.text')}</Head>
        {passwordField}
        <FormField
          id={`${id}-name`}
          name="name"
          label={t('twoFactor.name')}
          hint={t('twoFactor.nameHint')}
          defaultValue={items?.length ? '' : t('twoFactor.nameDefault')}
          maxLength={NAME_MAX}
          error={errors.name}
          readOnly={busy}
        />
        {alert}
        <DialogFooter>
          {back}
          <Button type="submit" disabled={busy}>
            {t(busy ? 'auth.submitting' : 'twoFactor.next')}
          </Button>
        </DialogFooter>
      </form>
    );
  }

  if (step.kind === 'scan') {
    const { enrollment } = step;
    return (
      <form key="scan" noValidate onSubmit={(e) => onConfirm(e, enrollment)} className="flex min-w-0 flex-col gap-5" aria-busy={busy}>
        <Head title={t('twoFactor.scan.title')}>{t('twoFactor.scan.text')}</Head>
        <img src={enrollment.qrCode} alt={t('twoFactor.scan.qr')} className="size-48 self-center rounded-lg bg-qr p-2" />
        <Button asChild variant="outline">
          <a href={enrollment.uri}>
            <ExternalLink aria-hidden />
            {t('twoFactor.scan.open')}
          </a>
        </Button>
        <Secret value={enrollment.secret} />
        <CodeField id={`${id}-code`} error={errors.code} readOnly={busy} />
        {alert}
        <DialogFooter>
          <DialogClose asChild>
            <Button type="button" variant="outline" disabled={busy}>
              {t('common.cancel')}
            </Button>
          </DialogClose>
          <Button type="submit" disabled={busy}>
            {t(busy ? 'auth.submitting' : 'twoFactor.scan.submit')}
          </Button>
        </DialogFooter>
      </form>
    );
  }

  if (step.kind === 'remove') {
    const last = items?.length === 1;
    return (
      <form key="remove" noValidate onSubmit={(e) => onRemove(e, step.item)} onChange={noteTyped} className="flex min-w-0 flex-col gap-5" aria-busy={busy}>
        <Head title={t('twoFactor.remove.title', { name: step.item.name })}>{t(last ? 'twoFactor.remove.last' : 'twoFactor.remove.text')}</Head>
        {passwordField}
        {alert}
        <DialogFooter>
          {back}
          <Button type="submit" variant="destructive" disabled={busy}>
            {t(busy ? 'auth.submitting' : last ? 'twoFactor.remove.confirmLast' : 'twoFactor.remove.confirm')}
          </Button>
        </DialogFooter>
      </form>
    );
  }

  if (step.kind === 'done') {
    // `items` ist noch der Stand von vorher
    const before = items?.length ?? 0;
    const result = step.removed ? (before === 1 ? 'off' : 'removed') : before ? 'added' : 'on';
    return (
      <div className="flex min-w-0 flex-col gap-5">
        <Head title={t(`twoFactor.done.${result}`)}>{t(`twoFactor.done.${result}Text`)}</Head>
        {result !== 'on' ? null : <p className="text-[15px] text-muted-foreground">{t('twoFactor.lost')}</p>}
        <DialogFooter>
          <DialogClose asChild>
            <Button autoFocus>{t('common.close')}</Button>
          </DialogClose>
        </DialogFooter>
      </div>
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <Head title={t('twoFactor.title')}>{t('twoFactor.intro')}</Head>
      {alert ??
        (items === null ? (
          <p role="status" className="text-muted-foreground">
            {t('twoFactor.loading')}
          </p>
        ) : items.length ? (
          <>
            <ul className="divide-y divide-border rounded-xl border border-border">
              {items.map((item) => (
                <li key={item.id} className="flex items-center gap-3 px-3 py-2">
                  <Smartphone className="size-5 shrink-0 text-muted-foreground" aria-hidden />
                  <div className="min-w-0 flex-1">
                    <p className="wrap-anywhere">{item.name || t('twoFactor.nameDefault')}</p>
                    <p className="text-sm text-muted-foreground">
                      {t('twoFactor.since', { date: new Date(item.createdAt).toLocaleDateString('de-DE') })}
                    </p>
                  </div>
                  <Button
                    variant="ghost"
                    className="text-destructive"
                    aria-label={t('twoFactor.remove.label', { name: item.name })}
                    onClick={() => go({ kind: 'remove', item })}
                  >
                    {t('twoFactor.remove.confirm')}
                  </Button>
                </li>
              ))}
            </ul>
            <p className="text-[15px] text-muted-foreground">{t('twoFactor.lost')}</p>
          </>
        ) : (
          <p className="text-[15px] text-muted-foreground">{t('twoFactor.off')}</p>
        ))}
      <DialogFooter>
        <DialogClose asChild>
          <Button variant="outline">{t('common.close')}</Button>
        </DialogClose>
        {problem ? (
          <Button onClick={() => void load()}>{t('deleteAccount.retry')}</Button>
        ) : items ? (
          <Button onClick={() => go({ kind: 'add' })}>{t(items.length ? 'twoFactor.addMore' : 'twoFactor.setUp')}</Button>
        ) : null}
      </DialogFooter>
    </div>
  );
}

function Head({ title, children }: { title: string; children: ReactNode }) {
  return (
    <DialogHeader>
      <DialogTitle className="wrap-anywhere">{title}</DialogTitle>
      <DialogDescription>{children}</DialogDescription>
    </DialogHeader>
  );
}

/** Schlüssel zum Abtippen, in Vierergruppen. Kopiert wird er ohne Leerzeichen. */
function Secret({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex flex-col gap-2">
      <p className="text-[15px]">{t('twoFactor.scan.secret')}</p>
      <p className="rounded-lg bg-muted px-3 py-2.5 font-medium wrap-anywhere select-text">{value.replace(/(.{4})(?=.)/g, '$1 ')}</p>
      <Button
        type="button"
        variant="outline"
        onClick={() => void navigator.clipboard?.writeText(value).then(() => setCopied(true), () => undefined)}
      >
        <Copy aria-hidden />
        <span aria-live="polite">{t(copied ? 'twoFactor.scan.copied' : 'twoFactor.scan.copy')}</span>
      </Button>
    </div>
  );
}
