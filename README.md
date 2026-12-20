# Ludera

**Buchempfehlungen aus der Bücherei Ludesch**

Ludera ist ein geplantes digitales Buchempfehlungstool für die Bücherei Ludesch. Leser:innen sollen ausgehend von einem Buch weitere passende Titel entdecken können – möglichst aus dem Bestand der eigenen Bücherei.

> Projektname: **Ludera**  
> Repository: https://github.com/SuperSludge/Ludera  
> Projektstatus: Konzept- und Datenanalysephase

## Ziel

Ludera soll passende Bücher aus dem Medienbestand der Bücherei Ludesch empfehlen. Als Ausgangspunkt dient ein ausgewähltes Buch. Darauf aufbauend sollen beispielsweise zehn ähnliche oder thematisch passende Titel vorgeschlagen werden.

Die Empfehlungen sollen sich auf den tatsächlichen Bestand der Bücherei beziehen und perspektivisch auch berücksichtigen, ob ein Buch aktuell verfügbar ist.

## Geplanter Funktionsumfang

- Buch im Bestand suchen und auswählen
- Passende Bücher aus dem eigenen Katalog empfehlen
- Empfehlungen anhand von Inhalten, Themen und weiteren Metadaten ermitteln
- Perspektivisch aktuelle Verfügbarkeit anzeigen
- Optional später: persönliche Empfehlungen auf Basis der eigenen Ausleihhistorie

Personalisierte Empfehlungen sind ausdrücklich eine mögliche spätere Erweiterung und noch keine festgelegte Anforderung für die erste Version.

## Ausgangslage

- Der Medienkatalog wird mit **LITTERAre** verwaltet.
- Der Bestand umfasst ungefähr 7.000 Medien.
- Ein vollständiger Katalogexport soll angefordert werden.
- Ob und in welcher Form LITTERAre Schnittstellen für Verfügbarkeit oder Ausleihdaten bereitstellt, ist noch zu klären.

## Vorgehen

Die Entwicklung beginnt bewusst mit einer Analyse der vorhandenen Katalogdaten. Die konkrete technische Umsetzung und die Wahl des Empfehlungsverfahrens werden erst danach festgelegt.

### 1. Vollständigen Katalogexport erhalten

Angefordert werden soll ein Export mit allen verfügbaren Feldern und Metadaten – nicht nur den grundlegenden bibliografischen Angaben.

Besonders relevant sind:

- Titel und Untertitel
- Autor:innen und weitere beteiligte Personen
- ISBN und andere Identifikatoren
- Beschreibungstexte, Klappentexte und Rezensionen
- Schlagwörter und Themen
- Systematik sowie Alters- und Interessensgruppen
- Erscheinungsjahr und Verlag
- Medienart und Umfang
- weitere vorhandene Katalogfelder

### 2. Datenqualität analysieren

Nach Erhalt des Exports wird untersucht:

- Welche Felder sind vorhanden und wie häufig sind sie befüllt?
- Wie vollständig und aussagekräftig sind die Beschreibungen?
- Gibt es fehlende oder ungültige ISBNs?
- Gibt es Dubletten oder widersprüchliche Metadaten?
- Sind Werte und Schreibweisen konsistent?
- Welche fehlenden Angaben lassen sich zuverlässig automatisiert ergänzen?

Fehlende Angaben sollen nicht ungeprüft durch vermutete Werte ersetzt werden. Bei einer automatischen Anreicherung sollen Quelle und Verlässlichkeit nachvollziehbar bleiben.

### 3. Empfehlungsverfahren evaluieren

Als mögliche Grundlage wurden bereits folgende Ansätze betrachtet:

- **Content-based Recommendations:** Bücher anhand ihrer Inhalte und Metadaten vergleichen.
- **Embeddings:** Texte in Vektoren umwandeln und semantische Ähnlichkeiten berechnen.
- **Externe Empfehlungen:** Empfehlungen externer Buchplattformen als zusätzliche Informationsquelle nutzen und mit dem lokalen Bestand abgleichen.
- **Hybridansatz:** Mehrere Verfahren kombinieren.
- **Collaborative Filtering:** Zusammenhänge aus anonymisierten Ausleihdaten ableiten, sofern geeignete Daten verfügbar sind.

Die tatsächliche Qualität hängt wesentlich von den vorhandenen Katalogdaten ab. Deshalb wird das Verfahren erst nach der Datenanalyse ausgewählt.

Bei einem Bestand von ungefähr 7.000 Medien ist es grundsätzlich realistisch, für den gesamten Bestand Embeddings zu berechnen und die Ähnlichkeiten vorab zu ermitteln. Die konkrete Umsetzung bleibt offen.

### 4. Verfügbarkeit integrieren

Empfehlungen und Verfügbarkeit sollen getrennt betrachtet werden:

- Die inhaltliche Ähnlichkeit eines Buches ändert sich selten.
- Die Verfügbarkeit kann sich laufend ändern und sollte daher möglichst aktuell aus LITTERAre bezogen werden.

Ob dafür eine geeignete API oder eine andere unterstützte Schnittstelle existiert, muss noch geklärt werden.

## Architektur – bisherige Überlegungen

Eine mögliche Lösung besteht aus zwei getrennten Bereichen:

1. **Offline-Datenverarbeitung:** Katalogdaten importieren, prüfen, gegebenenfalls anreichern und Empfehlungen vorberechnen.
2. **Webanwendung:** Bücher suchen und auswählen, Empfehlungen anzeigen und gegebenenfalls aktuelle Verfügbarkeit abrufen.

Ein Backend könnte für die erste Version möglicherweise entbehrlich sein, wenn die Empfehlungen statisch bereitgestellt werden können. Für personalisierte Empfehlungen oder geschützte Integrationen mit LITTERAre wäre hingegen ein Backend erforderlich.

Das ist eine Architekturüberlegung, noch keine endgültige Entscheidung.

## Datenschutz

Personalisierte Empfehlungen auf Basis der Ausleihhistorie sind datenschutzrechtlich besonders zu prüfen.

Insbesondere müssen Authentifizierung, Berechtigungen und der Umgang mit persönlichen Ausleihdaten geklärt werden. Zugangsdaten oder persönliche Tokens sollen nicht unüberlegt an einen externen Dienst übergeben oder dauerhaft gespeichert werden.

Eine erste Version soll möglichst ohne personenbezogene Ausleihdaten auskommen.

## Aktueller Status

- [x] Projektname **Ludera** festgelegt
- [x] GitHub-Repository angelegt
- [x] Grundidee und mögliche Empfehlungsverfahren besprochen
- [ ] Vollständigen LITTERAre-Katalogexport anfordern und erhalten
- [ ] Datenqualität und Feldvollständigkeit analysieren
- [ ] Möglichkeiten zur automatischen Datenanreicherung prüfen
- [ ] LITTERAre-Schnittstellen für Verfügbarkeit untersuchen
- [ ] Empfehlungsverfahren anhand des vollständigen Bestands auswählen
- [ ] Architektur und ersten Funktionsumfang festlegen
- [ ] Prototyp umsetzen und Empfehlungen qualitativ bewerten

## Grundsatz

**Zuerst die Daten verstehen, dann die Technik festlegen.**

Ludera soll auf den tatsächlich verfügbaren Daten und den Bedürfnissen der Bücherei aufbauen – nicht auf vorweggenommenen technischen Annahmen.
