import { Component, type ReactNode } from 'react';
import { TriangleAlert } from 'lucide-react';
import { t } from '@/shared/i18n';
import { Button } from '@/shared/ui/button';
import { reportError } from './errors';

type Props = { children: ReactNode; name: string };
type State = { failed: boolean };

/**
 * Fängt Fehler eines einzelnen Bereichs ab, damit nicht die ganze App ausfällt.
 * Navigation und andere Bereiche bleiben bedienbar.
 */
export class ModuleErrorBoundary extends Component<Props, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    reportError(error, this.props.name);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" className="mx-auto flex max-w-md flex-col items-center gap-3 px-6 py-16 text-center">
        <TriangleAlert className="size-8 text-destructive" aria-hidden />
        <h2 className="text-lg font-semibold">{t('error.title')}</h2>
        <p className="text-muted-foreground">{t('error.text')}</p>
        <Button onClick={() => window.location.reload()}>{t('error.reload')}</Button>
      </div>
    );
  }
}
