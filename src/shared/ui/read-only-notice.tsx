import { Eye } from 'lucide-react';
import { t } from '@/shared/i18n';

/** Hinweis für Gäste (Phase 7b): steht dort, wo sonst die Eingabezeile ist. */
export function ReadOnlyNotice({ householdName }: { householdName: string }) {
  return (
    <p role="status" className="flex items-start gap-3 rounded-xl border border-border bg-card px-4 py-3 text-[15px]">
      <Eye className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden />
      <span>{t('guest.banner', { name: householdName })}</span>
    </p>
  );
}
