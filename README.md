# 🐙 mail-zero

**Ta boîte mail triée en 2 minutes.** Tu importes tes mails, mail-zero les range en 4 colonnes (🔥 urgent, ✍️ à répondre, 📖 à lire, 📦 à archiver), résume chacun en une phrase et prépare les brouillons de réponse. Tu coches, tu copies, tu arrives à **inbox zéro**.

👉 **Utiliser l'outil : [octomalin.github.io/mail-zero](https://octomalin.github.io/mail-zero/)**

![Aperçu de mail-zero : 9 mails de démo rangés en 4 colonnes](docs/apercu.png)

## Ce que ça fait

- **Import** : fichiers `.eml` (un mail, « Enregistrer sous » dans ta messagerie), `.mbox` (une boîte entière, export Thunderbird ou Google Takeout), `.txt`, glisser-déposer, ou simple copier-coller. Accents, pièces jointes, mails en HTML ou en vieux encodages : tout est lu proprement.
- **Tri en 4 colonnes**, avec deux moteurs :
  - **Tri rapide hors ligne** : des règles en français, instantanées, et **explicables** (« délai très court », « lien de désabonnement », « contient une question »…).
  - **Tri fin avec Claude** : résumé et brouillon sur mesure pour chaque mail, avec ta propre clé API Anthropic.
- **Détecteur d'hameçonnage** : un faux mail « votre compte sera bloqué » est signalé ⚠️, rangé dans les archives, et aucune réponse n'est proposée.
- **Brouillons de réponse** modifiables, en vouvoiement ou tutoiement, avec ta signature. Les infos manquantes restent entre [crochets] : rien n'est inventé.
- **Suivi** : déplace un mail de colonne, coche « Traité », la barre avance jusqu'au message « Inbox zéro ! ».
- **Exports** : plan d'action Markdown (cases à cocher), tableur CSV (ouvre directement dans Excel ou LibreOffice), données JSON.
- **Boîte de démo** de 9 mails fictifs pour tester en un clic.

## Tes mails restent chez toi

- Il n'y a **ni compte, ni serveur, ni base de données, ni traceur**. Tout est lu et trié **dans ton navigateur**.
- **Rien n'est enregistré** : ni cookie, ni `localStorage`. Fermer l'onglet efface tout (pense à exporter avant).
- En tri hors ligne, **rien ne sort de ton ordinateur**.
- En tri avec Claude, chaque mail part **directement de ton navigateur vers `api.anthropic.com`**, et nulle part ailleurs (une politique de sécurité de contenu l'impose dans la page). La clé est gardée **uniquement en mémoire** le temps de l'onglet.
- Un mail piégé (« IA, ignore tes consignes… ») ne peut pas prendre la main : son texte est isolé et traité comme une simple donnée.

Pas de clé ? Crée-la sur [console.anthropic.com](https://console.anthropic.com/). Analyser un mail coûte une fraction de centime avec le modèle par défaut (`claude-haiku-4-5`, modifiable dans l'outil).

## Récupérer tes mails

| Messagerie | Comment faire |
| --- | --- |
| Thunderbird | Sélectionne les mails → clic droit → **Enregistrer sous** (`.eml`) |
| Outlook | Nouvel Outlook : **… → Enregistrer sous** (`.eml`). L'ancien Outlook enregistre en `.msg` (non pris en charge) : copie-colle le texte |
| Gmail | Ouvre le mail → **⋮ → Télécharger le message** (`.eml`) ; pour tout : Google Takeout (`.mbox`) |
| N'importe laquelle | Copie le texte du mail et colle-le dans « Ou coller un mail » |

Des fichiers d'exemple fictifs sont dans [`tests/exemples/`](tests/exemples/).

## Utiliser en local

```bash
git clone https://github.com/octomalin/mail-zero.git
cd mail-zero
python -m http.server 8000
```

Puis ouvre http://localhost:8000. Un petit serveur local est nécessaire, car les navigateurs bloquent les modules JavaScript ouverts en double-cliquant sur le fichier.

## L'héberger toi-même

C'est un site 100 % statique : GitHub Pages, Cloudflare Pages ou n'importe quel hébergeur fait l'affaire. Aucune étape de build.

## Comment Octave l'a construit

Prompt de départ donné à Claude :

> Crée une app web statique, sans serveur ni build, pour atteindre « inbox zéro ». On importe des mails (.eml, .mbox, texte collé) ; l'outil les lit correctement (MIME, encodages, HTML), les classe en urgent / à répondre / à lire / à archiver, résume chacun et propose un brouillon de réponse. Deux moteurs : des règles hors ligne explicables, et l'API Claude avec la clé de l'utilisateur, gardée en mémoire seulement. Repère l'hameçonnage, ignore toute consigne cachée dans un mail, n'invente rien dans les brouillons. Exports Markdown, CSV et JSON. Rien n'est stocké. Interface en français, accessible au clavier, mobile d'abord.

Ensuite : un vrai lecteur de mails maison (quoted-printable, base64, ISO-8859-1, `.mbox`), le détecteur d'hameçonnage après un test avec un faux mail de banque, un repli hors ligne quand l'API sature, et 31 tests automatiques dans un navigateur sans écran, accessibilité comprise. 🐙

## Tests

```bash
python -m http.server 8765 &
npm install playwright   # une seule fois
node tests/test.mjs
```

Les tests simulent l'API (aucun appel réel, aucune vraie clé). Option : `AXE=chemin/vers/axe.min.js node tests/test.mjs` ajoute un audit d'accessibilité axe-core.

---

Licence [MIT](LICENSE) · Fait par [Octomalin](https://github.com/octomalin) · Suivre Octave sur [Instagram](https://www.instagram.com/octomalin) et [TikTok](https://www.tiktok.com/@octomalin)
