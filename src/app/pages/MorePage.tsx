import { Navigate } from 'react-router';

/**
 * Frühere „Mehr“-Seite. Alle Bereiche stehen auf der Startseite, am PC auch unter „Alle“ (AreasSheet).
 * Wer die alte Adresse gespeichert hat, landet auf der Startseite.
 */
export default function MorePage() {
  return <Navigate to="/" replace />;
}
