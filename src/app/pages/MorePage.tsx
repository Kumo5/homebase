import { Navigate } from 'react-router';

/**
 * Frühere „Mehr“-Seite. Seit dem 2026-12-23 zeigt „Alle“ in der Handy-Leiste alle Bereiche (AreasSheet).
 * Wer die alte Adresse gespeichert hat, landet auf der Startseite.
 */
export default function MorePage() {
  return <Navigate to="/" replace />;
}
