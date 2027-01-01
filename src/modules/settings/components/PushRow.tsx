import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { BellRing } from 'lucide-react';
import { reportError, toUserMessage } from '@/shared/errors/errors';
import { t } from '@/shared/i18n';
import { pushState, sendTestPush, setPushDetailed, turnPushOff, turnPushOn } from '@/shared/push/push';
import { cachedPushSettings, loadPushSettings, PUSH_KINDS, savePushSettings, type PushSettings } from '@/shared/push/settings';
import { useData } from '@/shared/sync/DataProvider';
import { TransportError } from '@/shared/sync/types';
import { Button } from '@/shared/ui/button';
import { notify } from '@/shared/ui/notify';
import { Switch } from '@/shared/ui/switch';
import { Choice } from './Choice';
import { SettingsSheetRow } from './SettingsGroup';

/** Halbe Stunden; später als 22 Uhr nimmt der Server nicht (0028) */
const TIMES = Array.from({ length: 37 }, (_, i) => `${String(4 + Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);
const ALL_DAY = Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);
const plain = (time: string) => time.replace(/^0/, '');

const contents = [
  { value: 'short', label: t('push.contents.short') },
  { value: 'detailed', label: t('push.contents.detailed') },
] as const;

const message = (error: unknown) => (error instanceof TransportError ? t(error.kind === 'offline' ? 'push.error.offline' : 'push.error.server') : toUserMessage(error));

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title}>
      <h3 className="mb-2 font-semibold">{title}</h3>
      <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">{children}</div>
    </section>
  );
}

function SwitchRow({ title, text, ...control }: { title: string; text?: string; checked: boolean; disabled?: boolean; onCheckedChange: (on: boolean) => void }) {
  return (
    <div className="flex min-h-14 items-center gap-3 px-4 py-1">
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
        <span className="block font-medium">{title}</span>
        {text ? <span className="block text-sm text-muted-foreground">{text}</span> : null}
      </span>
      <Switch aria-label={title} {...control} />
    </div>
  );
}

function TimeRow({ label, value, times, disabled, onChange }: { label: string; value: string; times: readonly string[]; disabled: boolean; onChange: (time: string) => void }) {
  const id = useId();
  return (
    <div className="flex min-h-14 items-center gap-3 px-4 py-1">
      <label htmlFor={id} className="flex-1 font-medium">
        {label}
      </label>
      <select
        id={id}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        className="h-11 rounded-lg border border-input bg-card px-3 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-60"
      >
        {times.includes(value) ? null : <option value={value}>{plain(value)}</option>}
        {times.map((time) => (
          <option key={time} value={time}>
            {plain(time)}
          </option>
        ))}
      </select>
    </div>
  );
}

/** Einstellungen → Benachrichtigungen → Meldungen aufs Gerät (Block H) */
export function PushRow() {
  const { userId } = useData();
  const [device, setDevice] = useState(() => pushState(userId));
  const [settings, setSettings] = useState(() => cachedPushSettings(userId));
  const refresh = () => setDevice(pushState(userId));

  // Wer es im Gerät freigegeben hat und zurückkommt, soll nicht neu laden müssen
  useEffect(() => {
    document.addEventListener('visibilitychange', refresh);
    return () => document.removeEventListener('visibilitychange', refresh);
  }, [userId]);

  const text =
    device.state !== 'on' ? t(device.state === 'blocked' ? 'push.row.blocked' : 'push.row.off') : settings.daily_on ? t('push.row.daily', { time: plain(settings.daily_time) }) : t('push.row.noDaily');
  return (
    <SettingsSheetRow name="push" icon={BellRing} title={t('push.title')} text={text}>
      <PushContent device={device} refresh={refresh} settings={settings} setSettings={setSettings} />
    </SettingsSheetRow>
  );
}

function PushContent({
  device: { state, detailed },
  refresh,
  settings,
  setSettings,
}: {
  device: ReturnType<typeof pushState>;
  refresh: () => void;
  settings: PushSettings;
  setSettings: (settings: PushSettings) => void;
}) {
  const { userId, households } = useData();
  const [busy, setBusy] = useState(false);
  /** Ohne den Stand vom Server ließe sich nicht sagen, was ein Schalter ändert */
  const [loaded, setLoaded] = useState<'loading' | 'ready' | 'failed'>('loading');
  const latest = useRef(settings);
  const saving = useRef(Promise.resolve());
  const open = useRef(0);
  const failed = useRef(false);

  const show = (next: PushSettings) => {
    latest.current = next;
    setSettings(next);
  };
  const load = () => {
    setLoaded('loading');
    loadPushSettings(userId).then(
      (next) => {
        show(next);
        setLoaded('ready');
      },
      () => setLoaded('failed'),
    );
  };
  useEffect(load, [userId]);

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await action();
    } catch (error) {
      reportError(error, 'Benachrichtigungen');
      notify.error(message(error));
    }
    setBusy(false);
    refresh();
  };

  /** Nacheinander, damit schnelles Tippen in der richtigen Reihenfolge ankommt */
  const change = (patch: Partial<PushSettings>) => {
    show({ ...latest.current, ...patch });
    open.current++;
    saving.current = saving.current
      .then(() => savePushSettings(userId, patch))
      .catch((error: unknown) => {
        reportError(error, 'Benachrichtigungen');
        notify.error(message(error));
        failed.current = true;
      })
      .then(() => {
        // Erst nach der letzten Änderung: Was wirklich gilt, weiß dann nur der Server
        if (--open.current || !failed.current) return;
        failed.current = false;
        show(cachedPushSettings(userId));
        load();
      });
  };
  const toggle = (key: 'muted_kinds' | 'muted_households', id: string, on: boolean) => {
    const rest = latest.current[key].filter((x) => x !== id);
    change({ [key]: on ? rest : [...rest, id] });
  };

  if (state !== 'on') {
    const off = state === 'off';
    return (
      <div className="flex flex-col gap-4">
        {off ? <p>{t('push.off.text')}</p> : <p className="font-semibold">{t(`push.${state}.title`)}</p>}
        {off ? (
          <Button size="lg" disabled={busy} onClick={() => void run(() => turnPushOn(userId))}>
            {t('push.turnOn')}
          </Button>
        ) : null}
        <p className="text-muted-foreground">{t(off ? 'push.off.hint' : `push.${state}.text`)}</p>
      </div>
    );
  }

  const locked = loaded !== 'ready';
  return (
    <div className="flex flex-col gap-6">
      <Group title={t('push.device')}>
        <SwitchRow title={t('push.messages')} checked disabled={busy} onCheckedChange={() => void run(turnPushOff)} />
        <div className="px-4 py-3">
          <p className="font-medium">{t('push.contents')}</p>
          <Choice label={t('push.contents')} options={[...contents]} value={detailed ? 'detailed' : 'short'} disabled={busy} onChange={(value) => void run(() => setPushDetailed(userId, value === 'detailed'))} />
          <p className="mt-2 text-sm text-muted-foreground">{t(detailed ? 'push.contents.detailed.text' : 'push.contents.short.text')}</p>
        </div>
        <div className="px-4 py-3">
          <Button
            variant="outline"
            className="w-full"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await sendTestPush(userId);
                notify.info(t('push.test.sent'));
              })
            }
          >
            {t('push.test')}
          </Button>
        </div>
      </Group>

      {loaded === 'failed' ? (
        <div role="alert" className="flex flex-col items-start gap-3">
          <p className="text-muted-foreground">{t('push.loadFailed')}</p>
          <Button variant="outline" onClick={load}>
            {t('push.retry')}
          </Button>
        </div>
      ) : null}

      <Group title={t('push.account')}>
        <SwitchRow title={t('push.daily')} text={t('push.daily.text')} checked={settings.daily_on} disabled={locked} onCheckedChange={(daily_on) => change({ daily_on })} />
        {settings.daily_on ? <TimeRow label={t('push.time')} value={settings.daily_time} times={TIMES} disabled={locked} onChange={(daily_time) => change({ daily_time })} /> : null}
        <SwitchRow title={t('push.quiet')} text={t('push.quiet.text')} checked={settings.quiet_on} disabled={locked} onCheckedChange={(quiet_on) => change({ quiet_on })} />
        {settings.quiet_on ? (
          <>
            {/* Gleiche Zeiten hießen „keine Ruhezeit“, dafür gibt es den Schalter */}
            <TimeRow label={t('push.quiet.from')} value={settings.quiet_from} times={ALL_DAY.filter((time) => time !== settings.quiet_to)} disabled={locked} onChange={(quiet_from) => change({ quiet_from })} />
            <TimeRow label={t('push.quiet.to')} value={settings.quiet_to} times={ALL_DAY.filter((time) => time !== settings.quiet_from)} disabled={locked} onChange={(quiet_to) => change({ quiet_to })} />
          </>
        ) : null}
      </Group>

      <Group title={t('push.kinds')}>
        {/* Ohne Überblick bleiben nur die Erinnerungen an Termine */}
        {PUSH_KINDS.filter((kind) => settings.daily_on || kind === 'calendar').map((kind) => (
          <SwitchRow
            key={kind}
            title={t(`push.kind.${kind}`)}
            text={
              kind === 'calendar'
                ? t(settings.daily_on ? 'push.kind.calendar.text' : 'push.kind.calendar.only')
                : kind === 'finance'
                  ? t('push.kind.finance.text')
                  : kind === 'pantry'
                    ? t('push.kind.pantry.text')
                    : undefined
            }
            checked={!settings.muted_kinds.includes(kind)}
            disabled={locked}
            onCheckedChange={(on) => toggle('muted_kinds', kind, on)}
          />
        ))}
        <SwitchRow title={t('push.news')} text={t('push.news.text')} checked={settings.news_on} disabled={locked} onCheckedChange={(news_on) => change({ news_on })} />
      </Group>
      {households.length > 1 ? (
        <Group title={t('push.households')}>
          {households.map((h) => (
            <SwitchRow
              key={h.id}
              title={h.name}
              checked={!settings.muted_households.includes(h.id)}
              disabled={locked}
              onCheckedChange={(on) => toggle('muted_households', h.id, on)}
            />
          ))}
        </Group>
      ) : null}
    </div>
  );
}
