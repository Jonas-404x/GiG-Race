# Boxengarage

Die Garage im Menü entsteht in Blender; das Licht wird eingebacken. Arbeitsordner ist `GARAGE_DIR` mit

- `ph/<name>/` – Modelle von Poly Haven (1k, glTF),
- `rb/` – Overalls, Texturen und Bewegungen aus Microsoft Rocketbox,
- `gar/` – Zwischenstände.

Reihenfolge: `python tex.py` (im Ordner `gar`), danach mit `blender -b --factory-startup --python …` die Skripte `suits.py`, `people.py`, `garage.py` und `bake.py`. Die vier Dateien aus `gar/out` gehören nach `public/models`. `bake.py -- quick` rechnet eine grobe Vorschau.
