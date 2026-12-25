import { Eye, EyeOff } from 'lucide-react';
import { t } from '@/shared/i18n';
import { Button } from '@/shared/ui/button';
import { useHiddenAmounts } from '../data/hooks';
import { money } from './describe';

/** Ein Betrag. Sind Beträge verborgen, steht er auch nicht im Seiteninhalt (Bildschirmleser, Kopieren). */
export function Money({ cents, signed = false }: { cents: number; /** auch das Plus zeigen */ signed?: boolean }) {
  const [hidden] = useHiddenAmounts();
  if (!hidden) return <span className="whitespace-nowrap tabular-nums">{signed && cents > 0 ? `+${money(cents)}` : money(cents)}</span>;
  return (
    <span className="whitespace-nowrap">
      <span aria-hidden>{t('finance.amounts.masked')}</span>
      <span className="sr-only">{t('finance.amounts.hidden')}</span>
    </span>
  );
}

export function EyeButton() {
  const [hidden, setHidden] = useHiddenAmounts();
  const label = t(hidden ? 'finance.amounts.show' : 'finance.amounts.hide');
  return (
    <Button variant="ghost" size="icon" className="text-muted-foreground" aria-label={label} title={label} onClick={() => setHidden(!hidden)}>
      {hidden ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
    </Button>
  );
}

/** Satz mit einem Betrag darin, z. B. „{amount} im Monat“ */
export function WithMoney({ text, cents, signed }: { text: string; cents: number; signed?: boolean }) {
  const [before = '', after = ''] = text.split('{amount}');
  return (
    <>
      {before}
      <Money cents={cents} signed={signed} />
      {after}
    </>
  );
}
