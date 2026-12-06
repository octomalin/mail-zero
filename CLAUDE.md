# mail-zero

Mini-app web statique « inbox zéro » : on importe des mails (.eml, .mbox, .txt, copier-coller), l'outil les classe en 4 colonnes (urgent, à répondre, à lire, à archiver), résume chaque mail et propose un brouillon de réponse. Deux moteurs : règles hors ligne explicables, ou API Messages d'Anthropic appelée depuis le navigateur avec la clé de l'utilisateur.

## Commandes

- Lancer en local : `python -m http.server 8000` puis http://localhost:8000
- Tests : serveur sur le port 8765, puis `node tests/test.mjs` (Playwright requis ; l'API est simulée). `AXE=…/axe.min.js` ajoute l'audit axe-core, `CAPTURES=1` enregistre `tests/capture-mobile.png`.
- Le test régénère `docs/apercu.png`.
- Pas de build, pas de dépendance à l'exécution.

## Arborescence

- `js/eml.js` : lecteur de mails, logique pure sans DOM (en-têtes RFC 2047, MIME multipart, base64, quoted-printable, jeux de caractères, HTML → texte, .mbox, texte collé)
- `js/tri.js` : logique pure sans DOM (règles de tri, détecteur d'hameçonnage, résumé, brouillons, prompt Claude, lecture de la réponse JSON, exports MD/CSV/JSON)
- `js/demo.js` : boîte de démo (9 mails fictifs au format .eml brut)
- `js/app.js` : interface (import, tableau, détail, appels `fetch` à `https://api.anthropic.com/v1/messages`, 3 en parallèle, exports)
- `css/mail.css` : charte Octomalin
- `img/` : Octave (clin d'œil, victoire), copiés de `visuels/`
- `tests/test.mjs` : 12 tests de logique + 19 tests navigateur headless ; `tests/exemples/` : fichiers .eml/.mbox fictifs

## Règles

- Les fichiers sont lus en « chaîne binaire » (1 caractère = 1 octet) puis chaque partie est décodée avec son charset. Le texte déjà décodé (démo, collé) passe par `lireEml(t, { texte: true })`.
- La clé API ne vit que dans une variable JS : jamais de localStorage, sessionStorage, cookie, ni de clé dans le dépôt. Les mails non plus ne sont jamais stockés.
- La CSP de `index.html` n'autorise la connexion qu'à `api.anthropic.com` : ne pas l'élargir.
- Le mail est toujours placé entre balises `<mail>` (balises internes neutralisées) et traité comme une donnée (anti-injection).
- Un mail suspect (hameçonnage) va dans « À archiver », sans brouillon, quel que soit le moteur.
- Le prompt interdit d'inventer faits, prix, dates ou engagements : les manques restent entre [crochets].
- Tout texte affiché passe par `textContent` (jamais `innerHTML`) : un mail peut contenir n'importe quoi.
- Interface en français, accessible au clavier, mobile d'abord. Pas d'analytics.
- Les exemples utilisent des personnes, commerces et domaines fictifs (`.example`).
- Ne jamais écrire en clair le préfixe des clés Anthropic dans le dépôt (le script de publication le bloque) : dans les tests, il est construit par concaténation.
