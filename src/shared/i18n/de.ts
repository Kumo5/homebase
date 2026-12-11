/**
 * Alle Texte der Oberfläche (Deutsch). Eine weitere Sprache wäre später eine zweite Datei
 * mit denselben Schlüsseln. Platzhalter in geschweiften Klammern: {name}.
 */
export const de = {
  'app.name': 'HOMEBASE',
  'app.skipToContent': 'Zum Inhalt springen',

  'nav.main': 'Hauptnavigation',
  'nav.more': 'Mehr',
  'nav.moreTitle': 'Alle Bereiche',
  'nav.moreIntro': 'Hier findest du alle Bereiche von HOMEBASE. Was du nicht brauchst, kannst du in den Einstellungen ausblenden.',

  'module.dashboard': 'Start',
  'module.settings': 'Einstellungen',
  'module.design': 'Designübersicht',
  'module.design.description': 'Alle Bausteine auf einen Blick (nur lokal sichtbar)',
  'module.settings.description': 'Darstellung, Bereiche, Konto',

  'dashboard.greeting.morning': 'Guten Morgen',
  'dashboard.greeting.day': 'Hallo',
  'dashboard.greeting.evening': 'Guten Abend',
  'dashboard.empty.title': 'Hier entsteht dein Überblick',
  'dashboard.empty.text': 'Sobald du Einkaufslisten, Aufgaben und Termine anlegst, siehst du hier auf einen Blick, was heute ansteht.',

  'settings.appearance': 'Darstellung',
  'settings.appearance.hint': 'Gilt nur für dieses Gerät.',
  'settings.theme.system': 'Wie System',
  'settings.theme.light': 'Hell',
  'settings.theme.dark': 'Dunkel',
  'settings.modules': 'Bereiche',
  'settings.modules.hint': 'Ausgeblendete Bereiche verschwinden aus der Navigation. Deine Daten bleiben erhalten.',
  'settings.modules.empty': 'Noch keine Bereiche zum Ausblenden. Sie erscheinen hier, sobald es sie gibt.',
  'settings.modules.visible': '{name} anzeigen',
  'settings.account': 'Konto',
  'settings.account.text': 'Melde dich an, damit deine Daten auf allen Geräten gleich sind.',
  'settings.account.login': 'Anmelden',
  'settings.about': 'Über HOMEBASE',
  'settings.about.version': 'Version {version}',

  'auth.login.title': 'Anmelden',
  'auth.login.intro': 'Melde dich mit deiner E-Mail-Adresse und deinem Passwort an.',
  'auth.login.submit': 'Anmelden',
  'auth.login.toRegister': 'Noch kein Konto? Registrieren',
  'auth.register.title': 'Konto anlegen',
  'auth.register.intro': 'Lege dein HOMEBASE-Konto an. Danach bekommst du eine E-Mail zur Bestätigung.',
  'auth.register.submit': 'Konto anlegen',
  'auth.register.toLogin': 'Schon ein Konto? Anmelden',
  'auth.email': 'E-Mail-Adresse',
  'auth.password': 'Passwort',
  'auth.passwordRepeat': 'Passwort wiederholen',
  'auth.passwordHint': 'Mindestens {min} Zeichen.',
  'auth.notConnected': 'Die Anmeldung ist noch nicht angeschlossen. Das folgt im nächsten Schritt.',
  'auth.back': 'Zurück',

  'validation.email': 'Bitte gib eine gültige E-Mail-Adresse ein.',
  'validation.required': 'Bitte ausfüllen.',
  'validation.passwordMin': 'Das Passwort muss mindestens {min} Zeichen lang sein.',
  'validation.passwordMismatch': 'Die Passwörter stimmen nicht überein.',

  'pwa.update.text': 'Neue Version verfügbar',
  'pwa.update.action': 'Aktualisieren',
  'pwa.offlineReady': 'HOMEBASE funktioniert jetzt auch ohne Internet.',
  'pwa.ios.title': 'Tipp für das iPhone',
  'pwa.ios.text': 'Füge HOMEBASE über „Teilen“ → „Zum Home-Bildschirm“ hinzu. Nur so bleiben deine Daten auf dem iPhone dauerhaft gespeichert.',
  'pwa.ios.dismiss': 'Verstanden',

  'error.title': 'In diesem Bereich ist ein Fehler aufgetreten',
  'error.text': 'Deine gespeicherten Daten sind davon nicht betroffen. Lade den Bereich neu.',
  'error.reload': 'Neu laden',
  'error.offline': 'Keine Verbindung. Deine Änderung ist gespeichert und wird später übertragen.',
  'error.unknown': 'Etwas ist schiefgelaufen. Versuche es bitte noch einmal.',
  'error.storageFull': 'Der Speicher dieses Geräts ist voll. Gib etwas Platz frei und versuche es erneut.',

  'notFound.title': 'Diese Seite gibt es nicht',
  'notFound.action': 'Zur Startseite',

  'common.cancel': 'Abbrechen',
  'common.confirm': 'Bestätigen',
  'common.delete': 'Löschen',
  'common.close': 'Schließen',
} as const;

export type TextKey = keyof typeof de;
