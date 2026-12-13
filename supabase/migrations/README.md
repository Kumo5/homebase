# Migrationen

Nummerierte SQL-Dateien (0001_..., 0002_...). Bereits angewendete Dateien nie mehr ändern, sondern eine neue Datei anlegen.
Angewendet: 0001_grundlagen, 0002_fundament, 0003_ids_schuetzen (Phase 1b), 0004_einkauf (Phase 3a, 2026-12-13). Neue Migrationen erst nach Rückfrage anwenden,
danach supabase/tests/rechte.sql erweitern und ausführen sowie die Advisors prüfen (docs/DATENBANK.md).
