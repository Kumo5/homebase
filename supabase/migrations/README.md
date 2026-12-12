# Migrationen

Nummerierte SQL-Dateien (0001_..., 0002_...). Bereits angewendete Dateien nie mehr ändern, sondern eine neue Datei anlegen.
Angewendet (Phase 1b): 0001_grundlagen, 0002_fundament, 0003_ids_schuetzen. Neue Migrationen erst nach Rückfrage anwenden,
danach supabase/tests/rechte.sql erweitern und ausführen sowie die Advisors prüfen (docs/DATENBANK.md).
