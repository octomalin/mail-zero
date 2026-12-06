// Lecture des mails (logique pure, sans DOM) : fichiers .eml (RFC 5322 / MIME), boîtes .mbox et texte collé.
// Les fichiers sont lus en « chaîne binaire » (1 caractère = 1 octet) pour pouvoir décoder chaque partie
// avec son propre jeu de caractères.

const LIMITE_CORPS = 20000;

/** ArrayBuffer ou Uint8Array → chaîne binaire (1 caractère par octet). */
export function versChaineBinaire(octets) {
  const u8 = octets instanceof Uint8Array ? octets : new Uint8Array(octets);
  let s = "";
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return s;
}

function chaineVersOctets(s) {
  const u8 = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u8[i] = s.charCodeAt(i) & 0xff;
  return u8;
}

function decoderTexte(octets, charset) {
  let cs = String(charset || "utf-8").trim().toLowerCase().replace(/^["']|["']$/g, "");
  if (cs === "us-ascii" || cs === "ascii") cs = "utf-8";
  try {
    return new TextDecoder(cs).decode(octets);
  } catch {
    return new TextDecoder("utf-8").decode(octets);
  }
}

function base64VersOctets(s) {
  let propre = s.replace(/[^A-Za-z0-9+/]/g, "");
  if (propre.length % 4 === 1) propre = propre.slice(0, -1); // octet incomplet : on l'ignore
  propre += "=".repeat((4 - (propre.length % 4)) % 4);
  const bin = typeof atob === "function" ? atob(propre) : Buffer.from(propre, "base64").toString("latin1");
  return chaineVersOctets(bin);
}

function quotedPrintableVersOctets(s) {
  const sans = s.replace(/=\r?\n/g, "");
  const out = [];
  for (let i = 0; i < sans.length; i++) {
    const c = sans[i];
    if (c === "=" && /^[0-9A-Fa-f]{2}$/.test(sans.slice(i + 1, i + 3))) {
      out.push(parseInt(sans.slice(i + 1, i + 3), 16));
      i += 2;
    } else out.push(sans.charCodeAt(i) & 0xff);
  }
  return new Uint8Array(out);
}

/** En-tête écrit directement en 8 bits (fréquent) : UTF-8 si possible, sinon Windows-1252. */
function octetsBrutsEnTexte(s) {
  if (!/[\x80-\xff]/.test(s) || /[^\x00-\xff]/.test(s)) return s;
  const octets = chaineVersOctets(s);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(octets);
  } catch {
    return new TextDecoder("windows-1252").decode(octets);
  }
}

/** Décode les « mots encodés » des en-têtes (RFC 2047) : =?utf-8?B?…?= et =?iso-8859-1?Q?…?= */
export function decoderMotsEncodes(valeur) {
  return octetsBrutsEnTexte(String(valeur ?? ""))
    .replace(/(=\?[^?]+\?[BbQq]\?[^?]*\?=)\s+(?==\?)/g, "$1")
    .replace(/=\?([^?]+)\?([BbQq])\?([^?]*)\?=/g, (_, cs, enc, txt) => {
      const octets = enc.toUpperCase() === "B" ? base64VersOctets(txt) : quotedPrintableVersOctets(txt.replace(/_/g, " "));
      return decoderTexte(octets, cs.split("*")[0]);
    });
}

/** Sépare en-têtes et corps ; renvoie les en-têtes dépliés, clés en minuscules (première occurrence). */
function separer(brut) {
  const m = /\r?\n\r?\n/.exec(brut);
  const tete = m ? brut.slice(0, m.index) : brut;
  const corps = m ? brut.slice(m.index + m[0].length) : "";
  const entetes = {};
  const lignes = tete.split(/\r?\n/);
  let cle = null;
  for (const l of lignes) {
    if (/^[ \t]/.test(l) && cle) {
      entetes[cle] += " " + l.trim();
      continue;
    }
    const i = l.indexOf(":");
    if (i <= 0) { cle = null; continue; }
    const k = l.slice(0, i).trim().toLowerCase();
    if (k in entetes) { cle = null; continue; }
    cle = k;
    entetes[k] = l.slice(i + 1).trim();
  }
  return { entetes, corps };
}

function parametres(valeur) {
  const [principal, ...reste] = String(valeur || "").split(";");
  const params = {};
  for (const p of reste) {
    const i = p.indexOf("=");
    if (i < 0) continue;
    params[p.slice(0, i).trim().toLowerCase()] = p.slice(i + 1).trim().replace(/^"|"$/g, "");
  }
  return { valeur: principal.trim().toLowerCase(), params };
}

const ENTITES = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", deg: "°", euro: "€", copy: "©", reg: "®", trade: "™", middot: "·", bull: "•", hellip: "…",
  ndash: "–", mdash: "—", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", laquo: "«", raquo: "»", times: "×", shy: "",
  eacute: "é", egrave: "è", ecirc: "ê", euml: "ë", agrave: "à", acirc: "â", auml: "ä", icirc: "î", iuml: "ï", ocirc: "ô", ouml: "ö",
  ugrave: "ù", ucirc: "û", uuml: "ü", ccedil: "ç", oelig: "œ", aelig: "æ", yuml: "ÿ",
  Eacute: "É", Egrave: "È", Ecirc: "Ê", Agrave: "À", Acirc: "Â", Icirc: "Î", Ocirc: "Ô", Ccedil: "Ç", OElig: "Œ",
};

/** HTML → texte lisible (sans DOM, donc testable et sans risque d'exécution). */
export function htmlVersTexte(html) {
  return String(html || "")
    .replace(/<(head|style|script|title)[\s\S]*?<\/\1>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr|h[1-6]|blockquote|table)>/gi, "\n")
    .replace(/<li[^>]*>/gi, "• ")
    .replace(/<[^>]+>/g, "")
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
      if (e[0] === "#") {
        const n = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : "";
      }
      return ENTITES[e] ?? ENTITES[e.toLowerCase()] ?? m;
    })
    .replace(/[ \t ]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function decoderPartie(entetes, corps) {
  const enc = String(entetes["content-transfer-encoding"] || "").toLowerCase();
  const { params } = parametres(entetes["content-type"]);
  const octets = enc === "base64" ? base64VersOctets(corps) : enc === "quoted-printable" ? quotedPrintableVersOctets(corps) : chaineVersOctets(corps);
  return decoderTexte(octets, params.charset);
}

/** Parcourt l'arbre MIME : renvoie { texte, html, pj: [noms] }. */
function parcourir(entetes, corps, acc, profondeur = 0) {
  const ct = parametres(entetes["content-type"] || "text/plain");
  const dispo = parametres(entetes["content-disposition"]);
  const nom = decoderMotsEncodes(dispo.params.filename || ct.params.name || "");
  if (ct.valeur.startsWith("multipart/") && ct.params.boundary && profondeur < 8) {
    const b = "--" + ct.params.boundary;
    const morceaux = corps.split(b);
    for (const m of morceaux.slice(1)) {
      if (m.startsWith("--")) break;
      const p = separer(m.replace(/^\r?\n/, ""));
      parcourir(p.entetes, p.corps, acc, profondeur + 1);
    }
    return acc;
  }
  if (dispo.valeur === "attachment" || (nom && !ct.valeur.startsWith("text/"))) {
    acc.pj.push(nom || "pièce jointe");
    return acc;
  }
  if (ct.valeur === "message/rfc822") {
    acc.pj.push(nom || "mail transféré.eml");
    return acc;
  }
  if (ct.valeur === "text/html" && !acc.html) acc.html = decoderPartie(entetes, corps);
  else if ((ct.valeur === "text/plain" || ct.valeur === "") && !acc.texte) acc.texte = decoderPartie(entetes, corps);
  return acc;
}

/** "Camille Roux <camille@exemple.test>" → { nom, adresse } */
export function decouperAdresse(valeur) {
  const v = decoderMotsEncodes(valeur).trim();
  const m = /^(.*?)\s*<([^>]+)>/.exec(v);
  if (m) return { nom: m[1].replace(/^"|"$/g, "").trim(), adresse: m[2].trim().toLowerCase() };
  const a = /[^\s<>"]+@[^\s<>"]+/.exec(v);
  return { nom: a ? "" : v, adresse: a ? a[0].toLowerCase() : "" };
}

function dateIso(v) {
  if (!v) return "";
  const d = new Date(String(v).replace(/\s*\([^)]*\)\s*$/, ""));
  return Number.isNaN(d.getTime()) ? "" : d.toISOString();
}

/** Lit un mail brut (.eml). Renvoie un objet mail normalisé.
 *  Par défaut `brut` est une chaîne binaire (fichier lu octet par octet) ;
 *  avec { texte: true }, c'est du texte déjà décodé (collé, ou boîte de démo) : on le repasse en UTF-8. */
export function lireEml(brut, { texte: dejaTexte = false } = {}) {
  let source = String(brut || "").replace(/^﻿/, "");
  if (dejaTexte) source = versChaineBinaire(new TextEncoder().encode(source));
  const { entetes, corps } = separer(source);
  const acc = parcourir(entetes, corps, { texte: "", html: "", pj: [] });
  const de = decouperAdresse(entetes.from || "");
  const texte = (acc.texte || htmlVersTexte(acc.html)).replace(/\r\n/g, "\n").trim();
  const prio = String(entetes["x-priority"] || "") + " " + String(entetes.importance || "") + " " + String(entetes.priority || "");
  return {
    deNom: de.nom,
    deAdresse: de.adresse,
    a: decoderMotsEncodes(entetes.to || ""),
    objet: decoderMotsEncodes(entetes.subject || "").trim() || "(sans objet)",
    date: dateIso(entetes.date),
    corps: texte.slice(0, LIMITE_CORPS),
    pj: acc.pj,
    listeDiffusion: Boolean(entetes["list-unsubscribe"] || entetes["list-id"] || /bulk|list/i.test(entetes.precedence || "")),
    prioriteHaute: /(^|\s)[12](\s|$)|high|urgent/i.test(prio),
  };
}

/** Sépare une boîte .mbox (lignes « From … » en début de message). */
export function lireMbox(brut) {
  const s = String(brut || "").replace(/\r\n/g, "\n");
  return s
    .split(/^From .*$/m)
    .map((m) => m.replace(/^\n/, "").replace(/^>(>*From )/gm, "$1"))
    .filter((m) => m.trim())
    .map((m) => lireEml(m));
}

const ETIQ = {
  de: /^(de|from|expéditeur|expediteur)\s*:\s*(.*)$/i,
  objet: /^(objet|sujet|subject)\s*:\s*(.*)$/i,
  date: /^(date|envoyé|envoye|sent)\s*:\s*(.*)$/i,
  a: /^(à|a|to|pour|destinataire)\s*:\s*(.*)$/i,
};

/** Texte collé depuis une messagerie : un ou plusieurs mails séparés par une ligne « ===== » (3 = ou plus). */
export function lireTexteColle(texte) {
  return String(texte || "")
    .replace(/\r\n/g, "\n")
    .split(/^\s*={3,}\s*$/m)
    .map((t) => t.trim())
    .filter(Boolean)
    .map((t) => {
      if (/^(from|subject|received|return-path|message-id|mime-version)\s*:/im.test(t.split(/\n\n/)[0]) && /^(from|subject)\s*:/im.test(t)) return lireEml(t, { texte: true });
      const lignes = t.split("\n");
      const infos = {};
      let i = 0;
      for (; i < Math.min(lignes.length, 8); i++) {
        const l = lignes[i];
        const k = Object.keys(ETIQ).find((key) => ETIQ[key].test(l));
        if (!k) { if (!l.trim() && Object.keys(infos).length) i++; break; }
        infos[k] = ETIQ[k].exec(l)[2].trim();
      }
      const corps = lignes.slice(i).join("\n").trim();
      const de = decouperAdresse(infos.de || "");
      const premiere = corps.split("\n").find((l) => l.trim()) || "";
      return {
        deNom: de.nom,
        deAdresse: de.adresse,
        a: infos.a || "",
        objet: infos.objet || (premiere.length > 60 ? premiere.slice(0, 57) + "…" : premiere) || "(sans objet)",
        date: dateIso(infos.date),
        corps: corps.slice(0, LIMITE_CORPS),
        pj: [],
        listeDiffusion: false,
        prioriteHaute: false,
      };
    });
}

/** Choisit le bon lecteur selon le nom du fichier et son contenu. */
export function lireFichier(nom, chaineBinaire) {
  const n = String(nom || "").toLowerCase();
  if (n.endsWith(".mbox") || /^From \S+ /.test(chaineBinaire)) return lireMbox(chaineBinaire);
  if (n.endsWith(".eml")) return [lireEml(chaineBinaire)];
  return lireTexteColle(decoderTexte(chaineVersOctets(chaineBinaire), "utf-8"));
}
