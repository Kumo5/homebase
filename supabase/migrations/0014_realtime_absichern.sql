-- =====================================================================================================
-- 0014_realtime_absichern (Phase 7d, Nachschärfung nach Prüfagent): Nachschärfung
--
-- Problem: Regeln auf realtime.messages werden per ODER verknüpft („permissive“). Legt später eine andere
-- App im Projekt „meine-apps“ eine weite Regel an (z. B. „alle Angemeldeten dürfen alles lesen/senden“),
-- könnten fremde Konten die homebase-Kanäle hören oder dort selbst Signale senden.
-- Lösung: drei „restrictive“ Regeln. Sie gelten ZUSÄTZLICH zu allen anderen (UND-Verknüpfung) und betreffen
-- nur Kanäle, die mit „homebase:“ beginnen. Andere Apps bleiben unberührt.
--   Lesen:  homebase-Kanäle nur als aktives Mitglied (can_listen), egal welche anderen Regeln es gibt.
--   Senden: in homebase-Kanäle nie über die API. Die Trigger senden als Rolle „postgres“, die RLS umgeht
--           (geprüft: rolbypassrls = true); die Signale funktionieren deshalb weiter.
--   Je Rolle eine eigene Regel: Nicht angemeldete (anon) dürfen can_listen nicht aufrufen; für sie heißt
--   es schlicht „homebase-Kanäle nie“, ohne Funktionsaufruf.
--   Geprüft werden beide Namen: der Kanal der Verbindung (realtime.topic()) und der Kanal der Nachricht (topic).
-- Unberührt: alle Tabellen und Daten, die Regel aus 0013, die Trigger, die Publikation.
-- =====================================================================================================

create policy "homebase: Kanäle nur für Mitglieder (zusätzlich)"
  on realtime.messages
  as restrictive
  for select
  to authenticated
  using (
    (realtime.messages.topic not like 'homebase:%' and coalesce(realtime.topic(), '') not like 'homebase:%')
    or (realtime.messages.topic = realtime.topic() and (select homebase_private.can_listen(realtime.topic())))
  );

create policy "homebase: keine Kanäle ohne Anmeldung (zusätzlich)"
  on realtime.messages
  as restrictive
  for select
  to anon
  using (realtime.messages.topic not like 'homebase:%' and coalesce(realtime.topic(), '') not like 'homebase:%');

create policy "homebase: niemand sendet über die API (zusätzlich)"
  on realtime.messages
  as restrictive
  for insert
  to anon, authenticated
  with check (realtime.messages.topic not like 'homebase:%' and coalesce(realtime.topic(), '') not like 'homebase:%');
