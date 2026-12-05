---
path: datenschutz
description:
  Welche Daten diese Website und Ihre Buchung verwenden, wer sie erhält und welche Rechte Sie haben.
---

# Datenschutz

> :info: Firn & Farn ist erfunden: Diese Website ist eine Demo, und das Unternehmen ist ein
> Beispiel. Was diese Seite über den Besuch und Ihren Browser sagt, stimmt aber für diese Website.
> Die Buchung ist simuliert, wie „Wenn Sie buchen“ erklärt.

## Wer verantwortlich ist

Firn & Farn Appartements GmbH, Musterweg 0, 5753 Saalbach, Österreich,
[demo@vikkoch.com](mailto:demo@vikkoch.com). Einen Datenschutzbeauftragten haben wir nicht;
schreiben Sie uns direkt.

## Kurz gesagt

- Kein Tracking, keine Analyse, keine Werbung.
- Schriften, Karte und Bilder kommen von unserem eigenen Server, nicht von Dritten.
- Unser Server schreibt kein Zugriffsprotokoll.
- Buchungen gehen an unser Buchungssystem Beds24, Zahlungen an Stripe; unser Server behält keine
  davon. Auf dieser Demo ist beides simuliert.
- Ihre Kartendaten geben Sie nur auf der Zahlungsseite von Stripe ein; sie erreichen unseren Server
  nie.

## Wenn Sie die Website besuchen

Ihr Browser schickt bei jedem Aufruf seine IP-Adresse und technische Angaben wie die Sprache. Unser
Server braucht sie, um die Seite auszuliefern, und führt kein Zugriffsprotokoll. Um zu begrenzen,
wie oft Buchungen begonnen werden und wie oft man von der Zahlung zurückkehrt, behält er die
IP-Adresse und die Zeiten dieser Aufrufe eine Stunde lang im Arbeitsspeicher und vergisst sie dann.
Er schreibt nur Fehlermeldungen mit, etwa wenn Beds24 nicht antwortet, und wann ein solcher Fehler
behoben ist. Eine zu einer Buchung kann deren Nummer, Ferienwohnung und Daten nennen sowie Nummer
und Betrag der Zahlung bei Stripe, nie Ihren Namen oder Ihre Kontaktdaten; neuere Meldungen ersetzen
sie. Rechtsgrundlage ist unser berechtigtes Interesse, die Website sicher und zuverlässig zu
betreiben (Art. 6 Abs. 1 lit. f DSGVO).

Der Server ist bei einem Hosting-Anbieter gemietet, der für uns als Auftragsverarbeiter tätig ist.

## Was in Ihrem Browser bleibt

Die Website behält in Ihrem Browser, was sie braucht, um sich so zu zeigen, wie Sie sie aufgerufen
haben, daher fragen wir nicht um Einwilligung (§ 165 Abs. 3 Telekommunikationsgesetz 2021):

| Name      | Art              | Was es enthält                                                                                                              | Wie lange                                                           |
| --------- | ---------------- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| „season“  | Lokaler Speicher | Die gezeigte Saison und den Tag, an dem sie gespeichert wurde                                                               | 30 Tage beachtet, danach beim nächsten Besuch ersetzt oder gelöscht |
| „view“    | Cookie           | Dass Sie im Buchungsfeld den Kalender gewählt haben                                                                         | Höchstens 30 Tage                                                   |
| „booking“ | Sitzungsspeicher | Ihre Angaben im Buchungsformular und eine zufällige Kennung, mit der unser Server eine nicht bezahlte Woche wieder freigibt | Bis die Buchung bezahlt ist oder Sie den Tab schließen              |

## Wenn Sie buchen

Auf dieser Demo kommen die freien Wochen und Preise aus einem Simulator, der auch für Beds24 und
Stripe steht. Was Sie ins Buchungsformular eingeben, geht über unseren Server an den Simulator. Er
behält den Aufenthalt, die Zahl der Gäste und das Alter der Kinder in seinem Speicher, bis er neu
startet, nie Ihren Namen oder Ihre Kontaktdaten. Seine Zahlungsseite nimmt keine Karte, und bezahlt
wird nichts. Eine Website mit Beds24 und Stripe arbeitet so:

Die freien Wochen und Preise kommen aus Beds24, unserem Buchungssystem. Wenn Sie eine Woche buchen,
geben Sie Ihre Angaben in unser Buchungsformular ein: mindestens Vor- und Nachname und E-Mail, dazu,
was das Formular fragt oder Sie freiwillig angeben. Unser Server gibt sie an Beds24 weiter, das die
Buchung für uns führt. Den Betrag, Ihre E-Mail-Adresse und Nummer, Aufenthalt, Zahl der Gäste und
Alter der Kinder der Buchung gibt er an Stripe weiter, unseren Zahlungsanbieter, und leitet Sie auf
die Zahlungsseite von Stripe. Dort geben Sie Ihre Kartendaten ein: Stripe sichert sie nach dem
Sicherheitsstandard der Kartenbranche (PCI DSS), und sie erreichen unseren Server nie. Unser Server
speichert und protokolliert Ihre Angaben nicht.

Rechtsgrundlage ist der Mietvertrag, den Sie mit uns schließen (Art. 6 Abs. 1 lit. b DSGVO). Wir
bewahren Buchungen sieben Jahre auf, weil das Steuerrecht es verlangt (§ 132 Bundesabgabenordnung).

Nach der Zahlung leitet Stripe Sie auf unsere Bestätigungsseite zurück. Ihre Adresse trägt die
Nummer, die Stripe der Zahlung gegeben hat und mit der unser Server bei Stripe nachfragt, ob bezahlt
ist, und den Anreisetag; Namen oder Kontaktdaten trägt sie nicht. Beds24 schickt Ihnen dann die
Buchungsbestätigung per E-Mail.

## Wer Daten erhält

| Empfänger                     | Wofür                     | Rolle                    |
| ----------------------------- | ------------------------- | ------------------------ |
| Hosting-Anbieter              | Betrieb des Servers       | Auftragsverarbeiter      |
| Beds24                        | Buchungssystem            | Auftragsverarbeiter      |
| Stripe                        | Zahlung Ihrer Buchung     | eigener Verantwortlicher |
| Gemeinde Saalbach-Hinterglemm | Gästemeldung und Ortstaxe | gesetzliche Pflicht      |

Wenn Sie uns schreiben oder anrufen, verwenden wir Ihre Angaben nur, um Ihnen zu antworten.

## Ihre Rechte

Sie haben das Recht auf

1. Auskunft über die Daten, die wir über Sie haben,
2. Berichtigung falscher Daten,
3. Löschung, soweit uns kein Gesetz zur Aufbewahrung verpflichtet,
4. Einschränkung der Verarbeitung,
5. Datenübertragbarkeit und
6. Widerspruch gegen eine Verarbeitung aus berechtigtem Interesse.

Schreiben Sie uns dazu an [demo@vikkoch.com](mailto:demo@vikkoch.com). Sie können sich auch bei der
Österreichischen Datenschutzbehörde beschweren, Barichgasse 40–42, 1030 Wien,
[dsb.gv.at](https://www.dsb.gv.at).
