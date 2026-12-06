import { lireFichier, lireTexteColle, lireEml, versChaineBinaire } from "./eml.js";
import {
  CATEGORIES, ORDRE, analyserHorsLigne, brouillonModele, construirePrompt, corpsRequete, extraireTexte, lireAnalyse,
  exportCsv, exportJson, exportMarkdown, nomFichier,
} from "./tri.js";
import { BOITE_DEMO, CONTEXTE_DEMO, SIGNATURE_DEMO } from "./demo.js";

const API = "https://api.anthropic.com/v1/messages";
const MAX_MAILS = 500;
const MAX_OCTETS = 25 * 1024 * 1024;
const PARALLELE = 3;

const $ = (id) => document.getElementById(id);
const form = $("form");
const f = form.elements;

// Tout vit en mémoire : rien dans localStorage, rien sur un serveur. Fermer l'onglet efface tout.
let mails = [];
let suivant = 1;
let cle = "";
let ouvert = null;
let controleur = null;

f.cle.addEventListener("input", (e) => { cle = e.target.value.trim(); });

function reglages() {
  return { signature: f.signature.value, tutoiement: f.tutoiement.checked, contexte: f.contexte.value };
}

function etat(texte, erreur = false) {
  $("etat").textContent = texte;
  $("etat").classList.toggle("erreur", erreur);
}

const pluriel = (n, mot) => `${n} ${mot}${n > 1 ? "s" : ""}`;
const accord = (n) => (n > 1 ? "s" : "");

function majCompte(message) {
  const aTrier = mails.filter((m) => !m.tri).length;
  const base = mails.length
    ? `${pluriel(mails.length, "mail")} chargé${accord(mails.length)}` + (aTrier && aTrier < mails.length ? `, dont ${aTrier} à trier` : "") + "."
    : "Aucun mail chargé.";
  $("compte").textContent = message ? `${message} ${base}` : base;
  $("trier").disabled = mails.length === 0 || Boolean(controleur);
}

const empreinte = (m) => m.deAdresse + "|" + m.objet + "|" + m.date + "|" + m.corps.length;

function ajouter(nouveaux, origine) {
  const cles = new Set(mails.map(empreinte));
  let ajoutes = 0, doublons = 0, refuses = 0;
  for (const m of nouveaux) {
    const k = empreinte(m);
    if (cles.has(k)) { doublons++; continue; }
    if (mails.length >= MAX_MAILS) { refuses++; continue; }
    cles.add(k);
    mails.push({ ...m, id: suivant++, tri: null, traite: false });
    ajoutes++;
  }
  const parts = [`${pluriel(ajoutes, "mail")} ajouté${accord(ajoutes)} (${origine}).`];
  if (doublons) parts.push(`${pluriel(doublons, "doublon")} ignoré${accord(doublons)}.`);
  if (refuses) parts.push(`Limite de ${MAX_MAILS} mails atteinte.`);
  majCompte(parts.join(" "));
  return ajoutes;
}

// ---------- Import ----------

$("demo").addEventListener("click", () => {
  ajouter(BOITE_DEMO.map((b) => lireEml(b, { texte: true })), "boîte de démo");
  if (!f.signature.value) f.signature.value = SIGNATURE_DEMO;
  if (!f.contexte.value) f.contexte.value = CONTEXTE_DEMO;
  $("trier").focus();
});

async function importer(fichiers) {
  const liste = [...fichiers];
  const lus = [];
  const erreurs = [];
  for (const fi of liste) {
    if (fi.size > MAX_OCTETS) { erreurs.push(`${fi.name} : trop gros (25 Mo max)`); continue; }
    try {
      const trouves = lireFichier(fi.name, versChaineBinaire(await fi.arrayBuffer()));
      if (!trouves.length) erreurs.push(`${fi.name} : aucun mail trouvé`);
      lus.push(...trouves);
    } catch {
      erreurs.push(`${fi.name} : illisible`);
    }
  }
  ajouter(lus, pluriel(liste.length, "fichier"));
  etat(erreurs.join(" · "), erreurs.length > 0);
}

$("fichiers").addEventListener("change", (e) => { importer(e.target.files); e.target.value = ""; });
const depot = $("depot");
["dragenter", "dragover"].forEach((t) => depot.addEventListener(t, (e) => { e.preventDefault(); depot.classList.add("survol"); }));
["dragleave", "drop"].forEach((t) => depot.addEventListener(t, () => depot.classList.remove("survol")));
depot.addEventListener("drop", (e) => { e.preventDefault(); if (e.dataTransfer?.files?.length) importer(e.dataTransfer.files); });

$("ajouter-colle").addEventListener("click", () => {
  const lus = lireTexteColle(f.colle.value);
  if (!lus.length) { etat("Colle d'abord le texte d'un mail.", true); f.colle.focus(); return; }
  if (ajouter(lus, "copier-coller")) f.colle.value = "";
  etat("");
});

// ---------- Moteur ----------

function majMoteur() {
  const claude = f.moteur.value === "claude";
  $("bloc-cle").hidden = !claude;
  $("refaire").hidden = !claude;
}
form.querySelectorAll("input[name=moteur]").forEach((r) => r.addEventListener("change", majMoteur));
majMoteur();

class ErreurCle extends Error {}

async function demanderClaude(mail, signal) {
  const rep = await fetch(API, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": cle,
      "anthropic-version": "2023-06-01",
      "anthropic-dangerous-direct-browser-access": "true",
    },
    body: JSON.stringify(corpsRequete(construirePrompt(mail, reglages()), f.modele.value.trim() || "claude-haiku-4-5")),
    referrerPolicy: "no-referrer",
    signal,
  });
  const json = await rep.json().catch(() => ({}));
  if (rep.status === 401 || rep.status === 403) throw new ErreurCle("Clé API refusée : vérifie-la dans ta console Anthropic.");
  if (!rep.ok) throw new Error(json?.error?.message || `erreur ${rep.status}`);
  return { ...lireAnalyse(extraireTexte(json)), moteur: "claude" };
}

async function analyserAvecClaude(liste) {
  controleur = new AbortController();
  const { signal } = controleur;
  $("arreter").hidden = false;
  majCompte();
  let fait = 0, replis = 0, i = 0;
  let arret = "";
  etat(`Claude lit tes mails… 0 / ${liste.length}`);
  const ouvrier = async () => {
    while (i < liste.length && !signal.aborted) {
      const m = liste[i++];
      try {
        m.tri = await demanderClaude(m, signal);
      } catch (e) {
        if (e instanceof ErreurCle) { arret = e.message; controleur.abort(); break; }
        if (signal.aborted) break;
        m.tri = analyserHorsLigne(m, reglages());
        m.tri.raisons = [`Claude indisponible (${String(e.message || e).slice(0, 80)}) : tri hors ligne`, ...m.tri.raisons];
        replis++;
      }
      fait++;
      etat(`Claude lit tes mails… ${fait} / ${liste.length}`);
      afficher();
    }
  };
  await Promise.all(Array.from({ length: Math.min(PARALLELE, liste.length) }, ouvrier));
  const interrompu = signal.aborted;
  controleur = null;
  $("arreter").hidden = true;
  majCompte();
  if (arret) return etat(arret, true);
  const restants = liste.filter((m) => !m.tri).length;
  etat(
    (interrompu
      ? `Analyse arrêtée : ${pluriel(fait, "mail")} trié${accord(fait)}, ${restants} en attente.`
      : `C'est trié ! ${pluriel(fait, "mail")} analysé${accord(fait)} par Claude.`) +
      (replis ? ` ${replis} trié${accord(replis)} hors ligne suite à une erreur.` : "")
  );
}

$("arreter").addEventListener("click", () => controleur?.abort());

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!mails.length || controleur) return;
  const aTrier = mails.filter((m) => !m.tri);
  const cibles = aTrier.length ? aTrier : mails;
  if (f.moteur.value === "claude") {
    if (!cle) { etat("Colle d'abord ta clé API Anthropic (ou choisis le tri hors ligne).", true); f.cle.focus(); return; }
    $("tableau").hidden = false;
    await analyserAvecClaude(cibles);
  } else {
    for (const m of cibles) m.tri = analyserHorsLigne(m, reglages());
    etat(`C'est trié ! ${pluriel(cibles.length, "mail")} classé${accord(cibles.length)} en un éclair, hors ligne.`);
  }
  majCompte();
  afficher();
  $("tableau").hidden = false;
  $("tableau").focus();
});

// ---------- Tableau ----------

function badge(classe, texte) {
  const s = document.createElement("span");
  s.className = "badge " + classe;
  s.textContent = texte;
  return s;
}

function dateCourte(iso) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
}

function carte(m) {
  const li = document.createElement("li");
  const b = document.createElement("button");
  b.type = "button";
  b.className = "carte" + (m.traite ? " traite" : "");
  b.dataset.id = m.id;
  if (ouvert === m.id) b.setAttribute("aria-current", "true");
  const objet = document.createElement("span");
  objet.className = "objet";
  if (m.tri.suspect) objet.append(badge("suspect", "⚠️ suspect"));
  if (m.tri.moteur === "claude") objet.append(badge("ia", "Claude"));
  objet.append(m.objet);
  const qui = document.createElement("span");
  qui.className = "qui";
  qui.textContent = [m.deNom || m.deAdresse || "Expéditeur inconnu", m.date ? dateCourte(m.date) : ""].filter(Boolean).join(" · ");
  const res = document.createElement("span");
  res.className = "res";
  res.textContent = m.tri.resume;
  b.append(objet, qui, res);
  if (m.traite) b.setAttribute("aria-label", `Traité : ${m.objet}`);
  b.addEventListener("click", () => ouvrir(m.id));
  li.append(b);
  return li;
}

function afficher() {
  const tries = mails.filter((m) => m.tri);
  const zone = $("colonnes");
  zone.replaceChildren();
  for (const c of ORDRE) {
    const liste = tries
      .filter((m) => m.tri.categorie === c)
      .sort((a, b) => a.traite - b.traite || (b.date || "").localeCompare(a.date || ""));
    const col = document.createElement("section");
    col.className = "colonne c-" + c;
    col.setAttribute("aria-labelledby", "col-" + c);
    const h = document.createElement("h3");
    h.id = "col-" + c;
    const t = document.createElement("span");
    t.textContent = `${CATEGORIES[c].emoji} ${CATEGORIES[c].titre}`;
    const nb = document.createElement("span");
    nb.className = "nb";
    nb.textContent = String(liste.length);
    nb.setAttribute("aria-label", pluriel(liste.length, "mail"));
    h.append(t, nb);
    const aide = document.createElement("p");
    aide.className = "aide";
    aide.textContent = CATEGORIES[c].aide;
    const ul = document.createElement("ul");
    if (!liste.length) {
      const v = document.createElement("li");
      v.className = "vide";
      v.textContent = "Rien ici 🎈";
      ul.append(v);
    } else liste.forEach((m) => ul.append(carte(m)));
    col.append(h, aide, ul);
    zone.append(col);
  }
  const faits = tries.filter((m) => m.traite).length;
  $("avancement").max = Math.max(tries.length, 1);
  $("avancement").value = faits;
  $("txt-avancement").textContent = `${faits} traité${accord(faits)} sur ${tries.length}`;
  $("bravo").hidden = !(tries.length && faits === tries.length);
}

// ---------- Détail ----------

const selCat = $("detail-categorie");
for (const c of ORDRE) selCat.append(new Option(`${CATEGORIES[c].emoji} ${CATEGORIES[c].titre}`, c));

const mailOuvert = () => mails.find((m) => m.id === ouvert);

function ouvrir(id) {
  ouvert = id;
  const m = mailOuvert();
  if (!m) return;
  $("detail-meta").textContent = [
    "De : " + ([m.deNom, m.deAdresse && `<${m.deAdresse}>`].filter(Boolean).join(" ") || "inconnu"),
    m.date ? new Date(m.date).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" }) : "",
    m.pj.length ? "📎 " + m.pj.join(", ") : "",
  ].filter(Boolean).join(" · ");
  $("detail-objet").textContent = m.objet;
  $("detail-alerte").hidden = !m.tri.suspect;
  $("detail-resume").textContent = m.tri.resume;
  $("detail-raisons").textContent = m.tri.raisons.join(" · ");
  selCat.value = m.tri.categorie;
  $("detail-traite").checked = m.traite;
  $("detail-brouillon").value = m.tri.brouillon;
  $("bloc-brouillon").hidden = m.tri.suspect || !(m.tri.categorie === "urgent" || m.tri.categorie === "repondre");
  $("detail-corps").textContent = m.corps || "(vide)";
  $("detail").hidden = false;
  afficher();
  $("fermer").focus();
}

function fermer() {
  const id = ouvert;
  ouvert = null;
  $("detail").hidden = true;
  afficher();
  document.querySelector(`.carte[data-id="${id}"]`)?.focus();
}

$("fermer").addEventListener("click", fermer);
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("detail").hidden) fermer(); });

selCat.addEventListener("change", () => {
  const m = mailOuvert();
  if (!m) return;
  m.tri.categorie = selCat.value;
  m.tri.raisons = ["déplacé à la main", ...m.tri.raisons.filter((r) => r !== "déplacé à la main")];
  if (!m.tri.brouillon && !m.tri.suspect) m.tri.brouillon = brouillonModele(m, selCat.value, reglages());
  ouvrir(m.id);
  selCat.focus();
});

$("detail-traite").addEventListener("change", (e) => {
  const m = mailOuvert();
  if (!m) return;
  m.traite = e.target.checked;
  afficher();
});

$("detail-brouillon").addEventListener("input", (e) => {
  const m = mailOuvert();
  if (m) m.tri.brouillon = e.target.value;
});

$("copier").addEventListener("click", async () => {
  const texte = $("detail-brouillon").value;
  if (!texte.trim()) return etat("Rien à copier pour l'instant.", true);
  try {
    await navigator.clipboard.writeText(texte);
    etat("Brouillon copié ✔ Colle-le dans ta messagerie.");
  } catch {
    $("detail-brouillon").select();
    etat("Brouillon sélectionné : fais Ctrl+C (ou ⌘+C) pour copier.");
  }
});

$("refaire").addEventListener("click", async () => {
  const m = mailOuvert();
  if (!m) return;
  if (!cle) { etat("Colle d'abord ta clé API Anthropic dans « 2. Comment trier ».", true); return; }
  const b = $("refaire");
  b.disabled = true;
  etat("Claude relit ce mail…");
  try {
    m.tri = await demanderClaude(m);
    etat("Nouvelle analyse de Claude prête.");
    ouvrir(m.id);
  } catch (e) {
    etat(e.message || "Erreur réseau : vérifie ta connexion.", true);
  } finally {
    b.disabled = false;
  }
});

// ---------- Exports et remise à zéro ----------

function telecharger(contenu, ext, type) {
  const url = URL.createObjectURL(new Blob([contenu], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = nomFichier(ext);
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

document.querySelectorAll("[data-export]").forEach((b) =>
  b.addEventListener("click", () => {
    const tries = mails.filter((m) => m.tri);
    if (!tries.length) return etat("Trie d'abord ta boîte.", true);
    const type = b.dataset.export;
    if (type === "md") telecharger(exportMarkdown(tries), "md", "text/markdown;charset=utf-8");
    if (type === "csv") telecharger(exportCsv(tries), "csv", "text/csv;charset=utf-8");
    if (type === "json") telecharger(exportJson(tries), "json", "application/json");
    etat(`Export ${type.toUpperCase()} téléchargé.`);
  })
);

let confirmerVider = false;
$("vider").addEventListener("click", (e) => {
  const b = e.currentTarget;
  if (!confirmerVider) {
    confirmerVider = true;
    b.textContent = "Confirmer : tout effacer ?";
    setTimeout(() => { confirmerVider = false; b.textContent = "Tout effacer"; }, 5000);
    return;
  }
  confirmerVider = false;
  b.textContent = "Tout effacer";
  controleur?.abort();
  mails = [];
  ouvert = null;
  $("detail").hidden = true;
  $("tableau").hidden = true;
  majCompte("Tout est effacé.");
  etat("");
  $("demo").focus();
});

majCompte();
