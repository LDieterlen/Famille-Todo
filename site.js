// The site as a request handler, so that it runs alone (server.js) or mounted under a path
// of the family portal (`/taches/`), which then owns the family and the choice of profile.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { isSea, getAsset } from 'node:sea';
import * as m from './modele.js';

export const PUBLIC = path.join(import.meta.dirname, 'public');
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
};
const UN_AN = 60 * 60 * 24 * 365;

// Built as a Windows executable: the pages are embedded in it.
const lireDefaut = isSea() ? async f => Buffer.from(getAsset(f)) : async f => {
  const cible = path.resolve(PUBLIC, f);
  if (!cible.startsWith(PUBLIC + path.sep)) throw new Error('Hors de public.');
  return readFile(cible);
};

// [method, path pattern, handler, needs a chosen profile, alone only (the portal owns the family)]
const routes = [
  ['GET', /^\/api\/session$/, ({ moi, portail }) => ({
    moi,
    portail,
    jour: m.aujourdhui(),
    personnes: m.listerPersonnes(),
    teintes: m.TEINTES,
    preferences: moi ? m.preferences(moi.id) : {},
  })],
  ['POST', /^\/api\/session$/, ({ corps, res }) => {
    const p = m.profilConnecte(Number(corps.id));
    if (!p) throw new m.ErreurMetier(400, 'Ce profil ne peut pas se connecter.');
    res.setHeader('Set-Cookie', `profil=${p.id}; Path=/; Max-Age=${UN_AN}; HttpOnly; SameSite=Lax`);
    return { moi: p };
  }, false, true],
  ['DELETE', /^\/api\/session$/, ({ res }) => {
    res.setHeader('Set-Cookie', 'profil=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax');
    return {};
  }, false, true],

  ['GET', /^\/api\/personnes$/, () => m.listerPersonnes()],
  // Open without a profile so the very first one can be created from the login screen.
  ['POST', /^\/api\/personnes$/, ({ corps }) => m.creerPersonne(corps), false, true],
  ['PATCH', /^\/api\/personnes\/(\d+)$/, ({ params, corps }) => m.modifierPersonne(params[0], corps), true, true],
  ['DELETE', /^\/api\/personnes\/(\d+)$/, ({ params }) => m.supprimerPersonne(params[0]), true, true],

  ['GET', /^\/api\/accueil$/, ({ moi }) => m.accueil(moi.id), true],
  ['GET', /^\/api\/taches$/, ({ url, moi }) => m.taches(moi.id, { faites: url.searchParams.has('faites') }), true],
  ['POST', /^\/api\/taches$/, ({ corps, moi }) => m.creerTache(corps, moi.id), true],
  ['GET', /^\/api\/taches\/(\d+)$/, ({ params, moi }) => m.tache(params[0], moi.id), true],
  ['PATCH', /^\/api\/taches\/(\d+)$/, ({ params, corps, moi }) => m.modifierTache(params[0], corps, moi.id), true],
  ['DELETE', /^\/api\/taches\/(\d+)$/, ({ params, corps, moi }) => m.supprimerTache(params[0], moi.id, corps.version), true],
  ['POST', /^\/api\/taches\/(\d+)\/fait$/, ({ params, corps, moi }) => m.cocher(params[0], moi.id, corps.version), true],
  ['POST', /^\/api\/taches\/(\d+)\/garder$/, ({ params, corps, moi }) => m.garderSansDate(params[0], moi.id, corps.version), true],
  ['DELETE', /^\/api\/realisations\/(\d+)$/, ({ params, moi }) => m.annulerRealisation(params[0], moi.id), true],
  ['GET', /^\/api\/tri$/, ({ moi }) => m.aTrier(moi.id), true],
  ['POST', /^\/api\/tri$/, ({ moi }) => m.triFait(moi.id), true],

  ['GET', /^\/api\/lieux$/, ({ url, moi }) => m.lieux(url.searchParams.get('q') ?? '', moi.id), true],

  ['GET', /^\/api\/categories$/, ({ moi }) => m.resumeCategories(moi.id), true],
  ['POST', /^\/api\/categories$/, ({ corps, moi }) => m.creerCategorie(corps, moi.id), true],
  ['PUT', /^\/api\/categories\/ordre$/, ({ corps, moi }) => m.ordonnerCategories(corps.ids, moi.id), true],
  ['PATCH', /^\/api\/categories\/(\d+)$/, ({ params, corps, moi }) => m.modifierCategorie(params[0], corps, moi.id), true],
  ['DELETE', /^\/api\/categories\/(\d+)$/, ({ params, corps, moi }) => m.supprimerCategorie(params[0], moi.id, corps.vers), true],
  ['POST', /^\/api\/categories\/(\d+)\/reprendre$/, ({ params, moi }) => m.reprendreCategorie(params[0], moi.id), true],

  ['PATCH', /^\/api\/preferences$/, ({ corps, moi }) => m.ecrirePreferences(moi.id, corps), true],
];

const idDuCookie = req => /(?:^|;\s*)profil=(\d+)/.exec(req.headers.cookie ?? '')?.[1];

async function lireCorps(req) {
  const morceaux = [];
  let taille = 0;
  for await (const morceau of req) {
    taille += morceau.length;
    if (taille > 100_000) throw new m.ErreurMetier(413, 'Requête trop volumineuse.');
    morceaux.push(morceau);
  }
  // JSON only, even empty: a page of another site can send a form or text/plain without asking,
  // never JSON. The pages always send at least {}.
  if (!/^application\/json\b/.test(req.headers['content-type'] ?? '')) throw new m.ErreurMetier(415, 'JSON attendu.');
  if (!taille) return {};
  let corps;
  try {
    corps = JSON.parse(Buffer.concat(morceaux).toString('utf8'));
  } catch {
    throw new m.ErreurMetier(400, 'JSON invalide.');
  }
  if (corps === null || typeof corps !== 'object' || Array.isArray(corps)) throw new m.ErreurMetier(400, 'JSON invalide.');
  return corps;
}

function envoyerJson(res, statut, donnees) {
  res.writeHead(statut, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(donnees ?? {}));
}

// Options:
// - donnees: data folder (default: DONNEES, or `donnees` next to the code);
// - portail: set when mounted, { accueil, famille } (addresses of the portal's home and family
//   pages, relative to the site's); the family then comes from synchroniserFamille only;
// - lireActif: reads a file of public/ by its relative name ('app.js'), for a portal that
//   embeds the pages itself.
export function creerSite({ donnees, portail = null, lireActif = lireDefaut } = {}) {
  m.ouvrir(donnees);

  async function api(req, res, chemin, moi) {
    const url = new URL(req.url, 'http://local');
    for (const [methode, motif, traiter, profilRequis, seulement] of routes) {
      const trouve = motif.exec(chemin);
      if (!trouve || req.method !== methode) continue;
      if (seulement && portail) return envoyerJson(res, 403, { erreur: 'La famille se gère depuis le portail.' });
      if (profilRequis && !moi) return envoyerJson(res, 401, { erreur: 'Choisissez d’abord votre profil.' });
      const corps = methode === 'GET' ? {} : await lireCorps(req);
      return envoyerJson(res, 200, traiter({ params: trouve.slice(1), corps, moi, portail, res, url }));
    }
    envoyerJson(res, 404, { erreur: 'Adresse inconnue.' });
  }

  async function fichier(res, chemin) {
    const relatif = path.posix.normalize(chemin === '/' ? 'index.html' : chemin.slice(1));
    // Backslashes and drive letters too: Windows reads them as separators and roots.
    if (/[\\:\0]/.test(relatif) || relatif.startsWith('..') || path.posix.isAbsolute(relatif)) {
      return envoyerJson(res, 404, { erreur: 'Introuvable.' });
    }
    try {
      const contenu = await lireActif(relatif);
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(relatif)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache' });
      res.end(contenu);
    } catch {
      envoyerJson(res, 404, { erreur: 'Introuvable.' });
    }
  }

  return {
    // `chemin`: the decoded path below the site's mount point ('/', '/api/accueil'…).
    // `profil`: when mounted, the id of the person the portal recognised; alone, the cookie says.
    async traiter(req, res, chemin, profil) {
      try {
        const moi = m.profilConnecte(Number(portail ? profil : idDuCookie(req)));
        if (chemin.startsWith('/api/')) await api(req, res, chemin, moi);
        else await fichier(res, chemin);
      } catch (e) {
        if (e instanceof m.ErreurMetier) return envoyerJson(res, e.statut, { erreur: e.message });
        console.error(e);
        envoyerJson(res, 500, { erreur: 'Erreur du serveur.' });
      }
    },
    // The portal hands its family over at start-up and after each change to it.
    synchroniserFamille: m.synchroniserFamille,
    // What the portal takes over on its first start, ids kept.
    listerPersonnes: m.listerPersonnes,
  };
}
