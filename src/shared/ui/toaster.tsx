import { Toaster as Sonner } from 'sonner';
import { useTheme } from '@/shared/theme/ThemeProvider';

/** Kurze Rückmeldungen („Gelöscht – Rückgängig“). Farben folgen dem Designsystem. */
export function Toaster() {
  const { resolved } = useTheme();
  return (
    <Sonner
      theme={resolved}
      position="bottom-center"
      offset={{ bottom: 'calc(24px + env(safe-area-inset-bottom))' }}
      mobileOffset={{ bottom: 'calc(24px + env(safe-area-inset-bottom))' }}
      toastOptions={{
        duration: 4000,
        classNames: {
          toast: '!bg-popover !text-popover-foreground !border-border !rounded-xl !shadow-float !text-[15px] !font-sans',
          actionButton: '!bg-primary !text-primary-foreground !rounded-md !font-semibold !h-11 !px-4',
          description: '!text-muted-foreground',
        },
      }}
    />
  );
}
