-- Rückweg zu 0030 (verwaiste Dateien aufräumen). Verloren geht nur die Merkliste: Die Frist von 90 Tagen begänne nach einem erneuten
-- Einschalten von vorn. Keine Datei, kein Eintrag und kein Haushalt ändert sich. Schon gelöschte Dateien kommen dadurch nicht zurück.
-- Nur anhalten statt zurücksetzen: select cron.unschedule('homebase-clean-files');
-- Danach die Serverfunktion homebase-clean-files im Dashboard löschen, sie meldet sonst nur Fehler.
begin;
select cron.unschedule(jobid) from cron.job where jobname = 'homebase-clean-files';   -- auch, wenn er schon angehalten ist
drop function homebase.clean_files_begin(text);
drop function homebase_private.clean_files_begin(text), homebase_private.clean_files_tick(), homebase_private.orphan_files_now();
drop table homebase_private.orphan_files;
commit;
