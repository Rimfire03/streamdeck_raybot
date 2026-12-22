# Plugin Stream Deck – Raybot

Quatre actions (Node 24 intégré à Stream Deck, aucune dépendance) :

- **Stream Launcher** : lance `StreamLauncher.exe --profile|--start|--stop "<profil>"` (bascule, lancer ou fermer).
- **Roue à tourner** : POST sur l’adresse de lancement `/api/overlay/wheel/<jeton>/spin` (copiée depuis l’onglet Roue du panneau) ; le résultat tiré s’affiche sur la touche.
- **Dernier événement** (Stream Deck +, écran tactile) : affiche le dernier follow, sub, raid, bits… en interrogeant `/api/overlay/alerts/<jeton>` toutes les 2 s ; molette = 10 derniers événements, appui = retour au dernier.
- **Clip, Shoutout, Timer, Subathon** : via `/api/remote/<jeton>/tools` (V0.5.0) ; le timer et le subathon affichent le temps restant sur la touche.
- **Panel Raybot** : active/désactive/bascule des modules du Panel Raybot (raybot.fr) via `/api/remote/<jeton>/modules` ; la touche reflète l'état (vert = actif).

## Installation (dev)

Copier ou lier `fr.tomline.rimfire.sdPlugin` dans `%APPDATA%\Elgato\StreamDeck\Plugins\`, puis redémarrer Stream Deck.

## Réglages

Jeton : Panel Raybot du site, section « Télécommande Stream Launcher » (généré côté site). Collé une fois dans le champ commun de l'action ; stocké dans les réglages globaux Stream Deck.

## Migration depuis Team Rimfire

Le plugin parle maintenant à https://raybot.fr. Au premier démarrage après la mise à jour, le chemin de Stream Launcher et les réglages de chaque touche (profils, modules, favoris, giveaway, affichage des molettes) sont conservés ; seul le jeton de l'ancien site est abandonné, car il ne vaut rien sur Raybot : relier le compte une fois (action Panel Raybot, bouton « Lier mon compte Raybot »). Les adresses de roue et d'alertes collées depuis l'ancien site sont vidées et se remplissent seules une fois le compte lié.
