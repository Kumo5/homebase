import type { ComponentProps } from 'react';
import { t } from '@/shared/i18n';
import { FormField } from '@/shared/ui/form-field';

/** Feld für den 6-stelligen Code der Authenticator-App (Zahlentastatur, Vorschlag des Passwort-Managers) */
export function CodeField(props: Omit<ComponentProps<typeof FormField>, 'label' | 'type'>) {
  return (
    <FormField
      name="code"
      label={t('twoFactor.code')}
      hint={t('twoFactor.codeHint')}
      type="text"
      inputMode="numeric"
      autoComplete="one-time-code"
      maxLength={7}
      {...props}
    />
  );
}
