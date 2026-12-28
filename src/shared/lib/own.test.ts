import { expect, it } from 'vitest';
import { categoryIcon } from '@/shared/catalog/icons';
import { COLOR_CLASSES, colorClasses } from '@/shared/ui/colors';
import { locationIcon } from '@/modules/pantry/components/pantryStyle';
import { priorityIcon } from '@/modules/shopping/components/priorityStyle';
import { categoryIcon as taskIcon } from '@/modules/tasks/components/categoryStyle';

it('Unbekannte Symbole und Farben, auch „constructor“ und „__proto__“, fallen auf die Vorgabe zurück', () => {
  for (const name of ['constructor', '__proto__', 'toString', 'gibt-es-nicht']) {
    expect(colorClasses(name)).toBe(COLOR_CLASSES.grau);
    for (const icon of [categoryIcon, locationIcon, priorityIcon, taskIcon]) expect(icon(name)).toBe(icon(null));
  }
  expect(colorClasses('rot')).toBe(COLOR_CLASSES.rot);
  expect(locationIcon('fridge')).not.toBe(locationIcon(null));
});
