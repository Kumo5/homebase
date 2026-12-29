import { useState, type ReactNode } from 'react';
import {
  BookOpen,
  Calendar,
  CheckSquare,
  FileText,
  Landmark,
  NotebookPen,
  Package,
  ShoppingCart,
  Trash2,
  UtensilsCrossed,
  ScrollText,
  SprayCan,
  Plus,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/shared/ui/button';
import { ConfirmDialog } from '@/shared/ui/confirm-dialog';
import { EmptyState } from '@/shared/ui/empty-state';
import { FormField } from '@/shared/ui/form-field';
import { ModuleIcon } from '@/shared/ui/module-icon';
import { PageHeader } from '@/shared/ui/page-header';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from '@/shared/ui/sheet';
import type { ModuleAccent } from '@/shared/modules/types';

/**
 * Designübersicht – nur in der lokalen Entwicklung erreichbar (npm run dev → Seitenleiste bzw. „Alle“ → Designübersicht).
 * Zeigt alle Bausteine, damit man Farben, Größen und Zustände auf einen Blick prüfen kann.
 * Texte hier sind Beispiele.
 */

const accents: { accent: ModuleAccent; label: string; icon: typeof ShoppingCart }[] = [
  { accent: 'shopping', label: 'Einkauf', icon: ShoppingCart },
  { accent: 'pantry', label: 'Vorrat', icon: Package },
  { accent: 'tasks', label: 'Aufgaben', icon: CheckSquare },
  { accent: 'calendar', label: 'Kalender', icon: Calendar },
  { accent: 'finance', label: 'Finanzen', icon: Landmark },
  { accent: 'notes', label: 'Notizen', icon: NotebookPen },
  { accent: 'recipes', label: 'Rezepte', icon: UtensilsCrossed },
  { accent: 'cleaning', label: 'Putzplan', icon: SprayCan },
  { accent: 'contracts', label: 'Verträge', icon: ScrollText },
  { accent: 'documents', label: 'Dokumente', icon: FileText },
];

const swatches = [
  ['Hintergrund', 'bg-background'],
  ['Fläche', 'bg-card'],
  ['Hauptfarbe', 'bg-primary'],
  ['Gedämpft', 'bg-muted'],
  ['Rahmen', 'bg-border'],
  ['Warnung', 'bg-destructive'],
] as const;

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4 border-t border-border pt-6">
      <h2 className="text-[19px] font-semibold">{title}</h2>
      {children}
    </section>
  );
}

export default function DesignPage() {
  const [confirmOpen, setConfirmOpen] = useState(false);

  return (
    <>
      <PageHeader title="Designübersicht (nur lokal)" />
      <div className="flex flex-col gap-10 pb-10">
        <Block title="Farben">
          <div className="grid grid-cols-3 gap-3 sm:grid-cols-6">
            {swatches.map(([label, cls]) => (
              <div key={label} className="flex flex-col gap-1.5">
                <div className={`h-14 rounded-lg border border-border ${cls}`} />
                <span className="text-sm text-muted-foreground">{label}</span>
              </div>
            ))}
          </div>
        </Block>

        <Block title="Akzentfarben der Bereiche">
          <div className="flex flex-wrap gap-4">
            {accents.map(({ accent, label, icon }) => (
              <div key={accent} className="flex w-20 flex-col items-center gap-1.5 text-center">
                <ModuleIcon icon={icon} accent={accent} size="lg" />
                <span className="text-sm">{label}</span>
              </div>
            ))}
          </div>
        </Block>

        <Block title="Schrift">
          <div className="flex flex-col gap-2">
            <p className="text-[26px] leading-tight font-bold tracking-[-0.015em]">Seitentitel 26 px</p>
            <p className="text-[19px] font-semibold">Abschnittstitel 19 px</p>
            <p>Fließtext 16 px: Hafermilch, 2 l · Äpfel, 1,5 kg · 12,90 €</p>
            <p className="text-sm font-medium text-muted-foreground">Nebentext 14 px</p>
          </div>
        </Block>

        <Block title="Knöpfe">
          <div className="flex flex-wrap items-center gap-3">
            <Button>
              <Plus data-icon="inline-start" aria-hidden />
              Artikel hinzufügen
            </Button>
            <Button variant="secondary">Zweitrangig</Button>
            <Button variant="outline">Mit Rahmen</Button>
            <Button variant="ghost">Dezent</Button>
            <Button variant="destructive" onClick={() => setConfirmOpen(true)}>
              <Trash2 data-icon="inline-start" aria-hidden />
              Liste löschen
            </Button>
            <Button size="icon" variant="outline" aria-label="Hinzufügen">
              <Plus aria-hidden />
            </Button>
            <Button disabled>Deaktiviert</Button>
          </div>
        </Block>

        <Block title="Eingabefelder">
          <div className="grid max-w-md gap-4">
            <FormField id="demo-name" label="Name der Liste" placeholder="z. B. Wocheneinkauf" />
            <FormField id="demo-error" label="Menge" defaultValue="abc" error="Bitte gib eine Zahl ein." />
          </div>
        </Block>

        <Block title="Rückmeldungen und Blätter">
          <div className="flex flex-wrap gap-3">
            <Button
              variant="outline"
              onClick={() => toast('Gelöscht', { action: { label: 'Rückgängig', onClick: () => undefined } })}
            >
              Toast zeigen
            </Button>
            <Sheet>
              <SheetTrigger asChild>
                <Button variant="outline">Blatt von unten</Button>
              </SheetTrigger>
              <SheetContent side="bottom">
                <SheetHeader>
                  <SheetTitle>Artikel bearbeiten</SheetTitle>
                  <SheetDescription>So sehen Formulare auf dem Handy aus.</SheetDescription>
                </SheetHeader>
                <div className="flex flex-col gap-4 px-4 pb-6">
                  <FormField id="demo-sheet" label="Name" defaultValue="Hafermilch" />
                  <Button>Speichern</Button>
                </div>
              </SheetContent>
            </Sheet>
          </div>
        </Block>

        <Block title="Leerer Zustand">
          <EmptyState
            icon={BookOpen}
            accent="notes"
            title="Noch keine Notizen"
            text="Halte fest, was du nicht vergessen willst: Ideen, Anleitungen, Zählerstände."
            action={<Button>Erste Notiz schreiben</Button>}
          />
        </Block>
      </div>

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Liste „Wocheneinkauf“ löschen?"
        description="Die Liste und alle 12 Einträge werden gelöscht."
        confirmLabel="Liste löschen"
        destructive
        onConfirm={() => toast('Liste gelöscht')}
      />
    </>
  );
}
