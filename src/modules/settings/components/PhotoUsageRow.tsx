import { Images } from 'lucide-react';
import { usePhotoUsage } from '@/shared/files/usePhotoUsage';
import { t } from '@/shared/i18n';
import { SettingsRow } from './SettingsGroup';

const megabytes = (bytes: number) => (bytes / 1024 / 1024).toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** „Fotos belegen … MB“: alle Bilder aus Einkauf, Vorrat und Notizen, die man sehen darf */
export function PhotoUsageRow() {
  const bytes = usePhotoUsage();
  const text = bytes === undefined ? t('settings.photos.loading') : bytes === null ? t('settings.photos.offline') : t('settings.photos.usage', { size: megabytes(bytes) });
  return <SettingsRow icon={Images} title={t('settings.photos')} text={text} />;
}
