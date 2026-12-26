# 3D Virtual Art Gallery

Mixed-Reality-Kürteil von Abdulmuhsen Faozi Ahmed Noman Katsy und Mohammed Al-Sanabani. Grundlage ist unser Three.js-Museum aus Computergrafik.

## Starten

Im Projektordner einen lokalen Webserver starten.

```sh
python -m http.server 8000
```

Im Browser [localhost:8000](http://localhost:8000) öffnen. Für die Bibliotheken, die Mona Lisa und die Bodentextur braucht die Seite Internetzugang.

Alternativ den Projektordner in Visual Studio Code öffnen. Mit der Erweiterung **Live Server** von Ritwick Dey auf `index.html` rechtsklicken und **Open with Live Server** wählen. Den Editor während der Nutzung geöffnet lassen.

Für VR oder AR die Seite über HTTPS bereitstellen und die Adresse im Browser der Quest oder des Mobilgeräts öffnen. Der Browser muss den jeweiligen immersiven WebXR-Modus unterstützen. In AR ermöglicht WebXR-Hit-Test die Platzierung auf erkannten Flächen.

## Steuerung am Computer

Auf dem Startbildschirm **Explore on Desktop** wählen, um den Rundgang zu beginnen. Die große Anleitung erscheint nur beim ersten Einstieg nach dem Laden der Seite.

| Eingabe | Funktion |
| --- | --- |
| W / Pfeil nach oben | Vorwärts laufen |
| S / Pfeil nach unten | Rückwärts laufen |
| A / Pfeil nach links | Nach links laufen |
| D / Pfeil nach rechts | Nach rechts laufen |
| Linke Shift-Taste halten | Schneller laufen |
| Maus bewegen | Umsehen |
| Auf ein Gemälde klicken | Informationen anzeigen und die Kamera zum Bild bewegen |
| Während der Bildansicht erneut klicken | Infotafel schließen und die Maussteuerung fortsetzen |
| Während des Kameraflugs eine Taste drücken | Kameraflug abbrechen; zum Laufen die Bewegungstaste erneut drücken |
| Esc | Mauszeiger freigeben und einen laufenden Kameraflug beenden; der Raum bleibt sichtbar |
| Weiter erkunden | Maussteuerung und Rundgang wieder aufnehmen |

Zum Verschieben zuerst **Esc** drücken. Im Panel **Object Placement (Setup)** rechts oben unter **Select Painting** ein Gemälde auswählen. Die Regler **Position X**, **Position Y** und **Position Z** verschieben das Gemälde im Raum. Der Startbildschirm bleibt ausgeblendet, sodass die Änderung direkt sichtbar ist. Klicks im Panel lösen keine Bildauswahl und keinen Kameraflug aus. Mit **Weiter erkunden** geht der Rundgang weiter.

## Steuerung in VR

Das Museum direkt im Meta Quest Browser öffnen und auf dem Startbildschirm **Enter VR** wählen. Eine Abfrage der Brille zum Start der immersiven Sitzung bestätigen.

| Eingabe | Funktion |
| --- | --- |
| Kopf bewegen | Im Museum umsehen |
| Einen Schritt machen | Die Position im Museum ändert sich entsprechend |
| Linken Stick bewegen | In Blickrichtung laufen oder seitlich gehen |
| Rechten Stick nach links oder rechts bewegen | Sich in 30-Grad-Schritten drehen |
| Auf einen grünen Bodenpunkt zeigen und den Trigger drücken | Zum gewählten Punkt springen |
| Auf ein Gemälde oder die Skulptur zeigen und den Trigger drücken | Infotafel im Raum öffnen |
| Ins Leere zeigen und den Trigger drücken | Infotafel schließen |
| Auf die Skulptur zeigen und die seitliche Griff-Taste halten | Skulptur aufnehmen und mit dem Controller bewegen |
| Griff-Taste loslassen | Skulptur zurück in die Vitrine legen |

Zum Verlassen der VR-Ansicht die immersive Sitzung über das Systemmenü der Brille beenden. Danach erscheint wieder die Browseransicht.

Mit nur einem verbundenen Controller dient dessen Stick zum Laufen.

## Steuerung in AR

**Enter AR** wählen und das Gerät oder den Blick auf einen Tisch oder den Boden richten. Sobald der grüne Ring erscheint, auf dem Mobilgerät tippen oder in der Brille den Trigger drücken. Die Skulptur wird an dieser Stelle platziert. Für eine neue Position den Ring auf eine andere Stelle richten und erneut auswählen.

Wenn das Gerät keine Flächenerkennung unterstützt, platziert derselbe Trigger oder Tipp die Skulptur vor dem Blick.

| Eingabe | Funktion |
| --- | --- |
| Rechten Controller-Stick nach links oder rechts bewegen | Skulptur drehen |
| Rechten Controller-Stick nach oben oder unten bewegen | Skulptur vergrößern oder verkleinern |
| Rotate left / Rotate right | Skulptur schrittweise drehen |
| Smaller / Larger | Größe schrittweise ändern |
| Reset | Ursprüngliche Größe und Drehung wiederherstellen |
| Exit AR | AR-Sitzung beenden |

Die Größe ist auf das 0,4- bis 2-Fache begrenzt. Die Bildschirmtasten für Drehung, Größe und **Reset** erscheinen nach der Platzierung und benötigen WebXR-DOM-Overlay-Unterstützung. In der Brille lassen sich Drehung und Größe auch mit dem rechten Stick ändern. Wenn **Exit AR** nicht angezeigt wird, die Sitzung über das Systemmenü der Brille beenden.

Änderungen an den Positionen der Gemälde bleiben bis zum Neuladen der Seite erhalten. In AR bleiben Größe und Drehung beim erneuten Platzieren erhalten. Beim Beenden der AR-Sitzung werden Größe und Drehung zurückgesetzt.

## Projektdateien

- `index.html` enthält die Startseite, das Layout und die Schaltflächen.
- `app.js` baut den Ausstellungsraum auf und steuert den Rundgang am Computer.
- `xr.js` enthält die VR- und AR-Funktionen.
- `artworks/` enthält sieben lokal gespeicherte Gemäldebilder.

## Quellen

- [Three.js r150](https://github.com/mrdoob/three.js/tree/r150) und [dat.gui](https://github.com/dataarts/dat.gui) werden über unpkg geladen.
- [WebXR-Beispiele der Immersive Web Working Group](https://immersive-web.github.io/webxr-samples/) dienten als Referenz für XR-Eingabe und Hit Tests.
- Lokale Bilddateien von Wikimedia Commons: [American Gothic](https://commons.wikimedia.org/wiki/File:Grant_Wood_-_American_Gothic.jpeg), [The Bedroom](https://commons.wikimedia.org/wiki/File:Vincent_van_Gogh_-_The_Bedroom_-_Google_Art_Project.jpg), [A Sunday on La Grande Jatte](https://commons.wikimedia.org/wiki/File:A_Sunday_on_La_Grande_Jatte,_Georges_Seurat,_1884.jpg), [Paris Street; Rainy Day](https://commons.wikimedia.org/wiki/File:Gustave_Caillebotte_-_Paris_Street;_Rainy_Day_-_Google_Art_Project.jpg), [Water Lilies](https://commons.wikimedia.org/wiki/File:Claude_Monet_-_Water_Lilies_-_1906,_Ryerson.jpg).
- Weitere lokale Bilddateien von Wikimedia Commons: [Self-Portrait](https://commons.wikimedia.org/wiki/File:Van_Gogh_-_Selbstbildnis7.jpeg) und [The Song of the Lark](https://commons.wikimedia.org/wiki/File:Song_of_the_Lark_-_Jules_Breton.png).
- Die Mona Lisa stammt aus [Mike Bostocks Bilddatei](https://gist.github.com/mbostock/9511ae067889eefa5537eedcbbf87dab). Falls ein Bild nicht geladen werden kann, bleibt die Tafel mit Titel und Beschreibung auswählbar. Die Bodentextur stammt aus den [Three.js-Beispielen](https://threejs.org/examples/textures/hardwood2_diffuse.jpg).
