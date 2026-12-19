# GiG-Race

GT-Rennspiel im Browser: Einzelspieler gegen KI, Splitscreen zu zweit und Online-Lobbys mit Einladungscode/-link.
Alles prozedural (keine Asset-Downloads), Three.js für die Grafik, eigene Fahrphysik mit 240 Hz.

## Lokal starten

```bash
npm install
npm start          # http://localhost:8080
```

Voraussetzung: Node.js 18 oder neuer.

## Auf einem eigenen Linux-Server

Der Server ist nur ein Datei- und WebSocket-Relay. Die Physik läuft in den Browsern.
Er braucht praktisch keine CPU (ein 1-vCPU-VPS mit 512 MB RAM reicht für viele Lobbys).

```bash
git clone <repo> /opt/gt3io   # oder Ordner hochkopieren
cd /opt/gt3io
npm install --omit=dev
PORT=8080 node server.js
```

### Dauerhaft mit systemd

`/etc/systemd/system/gt3io.service`:

```ini
[Unit]
Description=GiG-Race
After=network.target

[Service]
WorkingDirectory=/opt/gt3io
ExecStart=/usr/bin/node server.js
Environment=PORT=8080
Restart=always
User=www-data

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now gt3io
```

(Alternativ mit PM2: `pm2 start server.js --name gt3io && pm2 save`.)

### Reverse-Proxy mit HTTPS (nginx)

WebSockets laufen unter `/ws`, deshalb müssen die Upgrade-Header weitergereicht werden:

```nginx
server {
  server_name deine-domain.de;
  location / {
    proxy_pass http://127.0.0.1:8080;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_read_timeout 3600s;
  }
}
```

Danach `sudo certbot --nginx -d deine-domain.de` für das Zertifikat. Der Client verbindet sich automatisch über `wss://`, wenn die Seite per HTTPS läuft.

Mit Caddy reicht `deine-domain.de { reverse_proxy 127.0.0.1:8080 }`.

### Kostenlose Hoster

Jeder Node-Hoster mit WebSocket-Unterstützung funktioniert, z. B. Render (Web Service, Start-Befehl `node server.js`) oder Fly.io.
Der Server liest den Port aus der Umgebungsvariable `PORT`.
Bei Gratis-Tarifen, die nach Inaktivität schlafen, dauert der erste Aufruf ein paar Sekunden.

## Einladen

In der Online-Lobby gibt es einen 6-stelligen Code und einen Link der Form `https://deine-domain.de/?join=ABC123`.
Wer den Link öffnet, tritt der Lobby direkt bei.

## Steuerung

| Aktion | Solo / Spieler 1 | Spieler 2 (Splitscreen) |
|---|---|---|
| Gas / Bremse | W / S (oder Pfeiltasten solo) | ↑ / ↓ |
| Lenken | A / D | ← / → |
| Handbremse | Leertaste | Shift rechts |
| Schalten (manuell) | E / Q | . / , |
| Kamera | C | M |
| Rückblick | X | - |
| Zurücksetzen | R | Rücktaste |
| Pause | Esc | Esc |

Gamepads werden unterstützt (RT/LT, linker Stick). Im Splitscreen bekommt jeder Spieler ein eigenes Gamepad.

## Projektaufbau

```
server.js                 HTTP + WebSocket-Relay (Lobbys, Startaufstellung, Ergebnisse)
public/index.html         Oberfläche
public/js/main.js         Menüs, Garage, Lobby, Rennstart
public/js/game/           Rennablauf, KI, HUD, Eingabe
public/js/physics/        Fahrzeugphysik und Kollisionen
public/js/track/          Streckendaten, Geometrie, Ideallinie
public/js/cars/           Fahrzeugdaten und prozedurale 3D-Modelle
public/js/audio/          Prozeduraler Motorsound
public/js/net/            Netzwerk-Client und Interpolation
tests/                    Physik- und Streckenprüfungen (node tests/…)
```
