import { useState } from 'react';
import { CalendarDays, Check } from 'lucide-react';
import { householdErrorMessage, setHolidayRegion } from '@/shared/household/actions';
import type { MyHousehold } from '@/shared/household/households';
import { t } from '@/shared/i18n';
import { REGIONS, type Region } from '@/shared/lib/holidays';
import { cn } from '@/shared/lib/utils';
import { useData } from '@/shared/sync/DataProvider';
import { notify } from '@/shared/ui/notify';
import { SettingsRow, SettingsSheetRow } from './SettingsGroup';

const label = (region: Region | null) => (region ? t(`region.${region}`) : t('settings.holidays.none'));

const CHOICES: readonly (Region | null)[] = [null, ...[...REGIONS].sort((a, b) => label(a).localeCompare(label(b), 'de'))];

/** Bundesland für die Feiertage im Kalender. Gilt für den ganzen Haushalt, ändern können es nur Eigentümer. */
export function HolidayRow({ household }: { household: MyHousehold }) {
  const { db, syncNow } = useData();
  const [saving, setSaving] = useState<Region | 'none' | null>(null);
  const title = t('settings.holidays');
  if (household.role !== 'owner') {
    return <SettingsRow icon={CalendarDays} title={title} text={t('settings.holidays.ownerOnly', { value: label(household.region) })} />;
  }

  async function choose(region: Region | null) {
    if (saving || region === household.region) return;
    setSaving(region ?? 'none');
    try {
      await setHolidayRegion(db, household, region);
      // Die Auswahl kommt mit dem Abgleich zurück aufs Gerät; beim persönlichen Haushalt steht sie schon da
      const synced = syncNow();
      if (!household.personal && !(await synced).ok) notify.important(t('settings.holidays.later'));
    } catch (error) {
      notify.error(householdErrorMessage(error));
    } finally {
      setSaving(null);
    }
  }

  return (
    <SettingsSheetRow
      name={`holidays-${household.id}`}
      icon={CalendarDays}
      title={title}
      text={label(household.region)}
      hint={t('settings.holidays.hint', { name: household.name })}
    >
      <div role="radiogroup" aria-label={title} aria-busy={saving !== null} className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
        {CHOICES.map((region) => {
          const checked = household.region === region;
          return (
            <button
              key={region ?? 'none'}
              type="button"
              role="radio"
              aria-checked={checked}
              onClick={() => void choose(region)}
              className={cn(
                'flex min-h-12 w-full items-center gap-3 px-4 py-2 text-left outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset',
                checked && 'font-medium',
                saving === (region ?? 'none') && 'opacity-60',
              )}
            >
              <span className="flex-1">{label(region)}</span>
              {checked ? <Check aria-hidden className="size-5 text-primary" /> : null}
            </button>
          );
        })}
      </div>
    </SettingsSheetRow>
  );
}
