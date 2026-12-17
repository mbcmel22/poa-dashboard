/**
 * POA : veille SEO, ASO et SEA des concurrents (gratuit, crédit Apify gratuit compris).
 *
 * Fichier à ajouter dans le projet Apps Script (Fichiers > + > Script, nom : SEO).
 * Il ne modifie aucun fichier existant. Une seule ligne est à ajouter dans doGet (Code.gs) :
 *   if (e && e.parameter && e.parameter.action === 'seo') return apiSeo_(e.parameter);
 *
 * À lancer une fois : configurerSeo (onglets pré-remplis + collecte chaque dimanche vers 3 h).
 * Puis testerSeo pour un premier relevé complet (résultats environ 10 minutes après).
 *
 * Sources :
 *   - ASO App Store : API publique d'Apple (gratuite, sans clé)
 *   - ASO Google Play : pages publiques du Play Store (gratuit)
 *   - SEO Google : acteur Apify apify~google-search-scraper (top 10 + annonces de chaque recherche)
 *   - SEA Google : acteur Apify solidcode~ads-transparency-scraper (Google Ads Transparency Center)
 *   - Pubs Meta : acteur Apify curious_coder~facebook-ads-library-scraper (Meta Ad Library, France)
 * Chaque lancement Apify a un plafond de dépense (maxTotalChargeUsd) et un nombre maximum de résultats :
 * on paie ce qui est réellement collecté, le plafond n'est qu'un garde-fou. Le crédit gratuit de 5 $ par mois
 * est partagé avec les relevés Instagram et TikTok de la veille.
 * Le compte gratuit n'accepte que 5 robots en même temps : les lancements passent par une file d'attente,
 * vidée au fil des vérifications de recupererCollecteSeo.
 */

const SEO = {
  MOTS: 'SEO_motscles', CONC: 'SEO_concurrents',
  SERP: 'SEO_serp', ASO: 'ASO_classement', APPS: 'ASO_apps', ADS: 'SEA_annonces',
  PAYS: 'fr', LANGUE: 'fr',
  JOUR: ScriptApp.WeekDay.SUNDAY, HEURE: 3,
  PUBS_TOUTES_LES: 2,               // semaines entre deux relevés de pubs (Meta et Google)
  ACTEUR_SERP: 'apify~google-search-scraper',
  ACTEUR_GADS: 'solidcode~ads-transparency-scraper',
  ACTEUR_META: 'curious_coder~facebook-ads-library-scraper',
  PLAFOND_USD: { serp: 0.5, gads: 0.15, meta: 0.5 },  // 0,50 $ : minimum imposé par certains robots
  PUBS_PAR_CONCURRENT: 20,
  ASO_PROFONDEUR: 50,               // classement suivi jusqu'à la 50e place
  GARDER_JOURS: 400,
  ESSAIS_MAX: 14,
};

const SEO_MOTS_ENTETE = ['Mot-clé', 'Groupe', 'SEO', 'ASO', 'Actif'];
const SEO_CONC_ENTETE = ['Nom', 'Type', 'Domaine', 'App Store ID', 'Google Play ID', 'Recherche pubs', 'Actif'];
const SEO_SERP_ENTETE = ['Date', 'Mot-clé', 'Groupe', 'Type', 'Position', 'Domaine', 'Concurrent', 'URL', 'Titre', 'Description'];
const SEO_ASO_ENTETE = ['Date', 'Store', 'Mot-clé', 'Position', 'App', 'App ID', 'Concurrent', 'Note', 'Avis'];
const SEO_APPS_ENTETE = ['Date', 'Store', 'Concurrent', 'App', 'App ID', 'Note', 'Avis', 'Version', 'Mise à jour', 'Accroche'];
const SEO_ADS_ENTETE = ['Source', 'Id', 'Concurrent', 'Annonceur', 'Format', 'Titre', 'Texte', 'Lien', 'Début', 'Dernière vue', 'Jours actifs', 'Plateformes', 'Mot-clé', 'Relevé le'];

/* Groupes : territoire (plats préférés en mieux), app (intention de téléchargement),
   veille (discours concurrent, non ciblé par POA), marque */
const SEO_MOTS_DEPART = [
  ['lasagnes healthy', 'territoire', 'oui', 'non'], ['gratin dauphinois léger', 'territoire', 'oui', 'non'],
  ['carbonara légère', 'territoire', 'oui', 'non'], ['tartiflette légère', 'territoire', 'oui', 'non'],
  ['fondue légère', 'territoire', 'oui', 'non'], ['pizza healthy maison', 'territoire', 'oui', 'non'],
  ['burger healthy', 'territoire', 'oui', 'non'], ['crêpes healthy', 'territoire', 'oui', 'non'],
  ['recette healthy facile', 'territoire', 'oui', 'oui'], ['comment alléger une recette', 'territoire', 'oui', 'non'],
  ['remplacer la crème fraîche', 'territoire', 'oui', 'non'],
  ['application recette', 'app', 'oui', 'oui'], ['application recette healthy', 'app', 'oui', 'oui'],
  ['application nutrition', 'app', 'oui', 'oui'], ['application rééquilibrage alimentaire', 'app', 'oui', 'oui'],
  ['coach nutrition application', 'app', 'oui', 'oui'], ['compteur calories', 'app', 'oui', 'oui'],
  ['application perte de poids', 'veille', 'oui', 'oui'], ['recette minceur', 'veille', 'oui', 'oui'],
  ['menu de la semaine équilibré', 'veille', 'oui', 'oui'], ['manger équilibré sans se priver', 'veille', 'oui', 'non'],
  ['batch cooking healthy', 'veille', 'oui', 'oui'],
  ['poa food', 'marque', 'oui', 'oui'], ['poa application', 'marque', 'oui', 'oui'],
].map(r => r.concat(['oui']));

const SEO_CONC_DEPART = [
  ['POA', 'nous', 'poa-food.fr', '', '', '', 'oui'],
  ['Jow', 'concurrent', 'jow.fr', '1301257625', 'com.wishop.dev.jow', 'Jow', 'oui'],
  ['Yazio', 'concurrent', 'yazio.com', '946099227', 'com.yazio.android', 'Yazio', 'oui'],
  ['MyFitnessPal', 'concurrent', 'myfitnesspal.com', '341232718', 'com.myfitnesspal.android', 'MyFitnessPal', 'oui'],
  ['Foodvisor', 'concurrent', 'foodvisor.io', '1064020872', 'io.foodvisor.foodvisor', 'Foodvisor', 'oui'],
  ['Lifesum', 'concurrent', 'lifesum.com', '286906691', 'com.sillens.shapeupclub', 'Lifesum', 'oui'],
  ['Petit Citron', 'concurrent', 'petitcitron.fr', '', 'fr.petitcitron.app', 'Petit Citron', 'oui'],
  ['Marmiton', 'seo', 'marmiton.org', '', '', '', 'oui'],
  ['750g', 'seo', '750g.com', '', '', '', 'oui'],
];

/* ==========================================================================
   FONCTIONS À LANCER
   ========================================================================== */

/** Une fois : crée et pré-remplit les onglets, installe la collecte hebdomadaire. */
function configurerSeo() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const pre = (nom, entete, lignes) => {
    let sh = ss.getSheetByName(nom);
    if (!sh) { sh = ss.insertSheet(nom); sh.getRange(1, 1, 1, entete.length).setValues([entete]).setFontWeight('bold'); sh.setFrozenRows(1); }
    if (sh.getLastRow() < 2 && lignes.length) sh.getRange(2, 1, lignes.length, entete.length).setValues(lignes);
  };
  pre(SEO.MOTS, SEO_MOTS_ENTETE, SEO_MOTS_DEPART);
  pre(SEO.CONC, SEO_CONC_ENTETE, SEO_CONC_DEPART);
  [[SEO.SERP, SEO_SERP_ENTETE], [SEO.ASO, SEO_ASO_ENTETE], [SEO.APPS, SEO_APPS_ENTETE], [SEO.ADS, SEO_ADS_ENTETE]].forEach(([n, e]) => pre(n, e, []));
  ScriptApp.getProjectTriggers().filter(t => ['lancerCollecteSeo', 'recupererCollecteSeo'].includes(t.getHandlerFunction())).forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('lancerCollecteSeo').timeBased().onWeekDay(SEO.JOUR).atHour(SEO.HEURE).nearMinute(15).inTimezone(AUTO.FUSEAU).create();
  Logger.log('SEO : onglets prêts, collecte chaque dimanche vers 3 h. Lance testerSeo pour un premier relevé.');
}

/** Premier relevé complet (pubs comprises), résultats environ 10 minutes après. */
function testerSeo() { lancerCollecteSeo_(true); }

/** Déclencheur hebdomadaire. */
function lancerCollecteSeo() { lancerCollecteSeo_(false); }

/* ==========================================================================
   COLLECTE
   ========================================================================== */

function lancerCollecteSeo_(forcerPubs) {
  const bilan = [];
  const mots = seoMots_(), conc = seoConcurrents_();
  // 1. ASO : gratuit, en direct
  try { bilan.push('App Store ' + seoAsoApple_(mots, conc)); } catch (e) { bilan.push('App Store en erreur (' + e.message + ')'); }
  try { bilan.push('Google Play ' + seoAsoPlay_(mots, conc)); } catch (e) { bilan.push('Google Play en erreur (' + e.message + ')'); }
  // 2. Apify : file de lancements, vidée ici puis par recupererCollecteSeo (5 robots simultanés au plus)
  const etat = { runs: { gads: [] }, file: [], essais: 0, date: seoAujourdhui_() };
  const token = PropertiesService.getScriptProperties().getProperty('APIFY_TOKEN');
  if (!token) bilan.push('Apify non branché (APIFY_TOKEN absent)');
  else {
    const semaine = Number(Utilities.formatDate(new Date(), AUTO.FUSEAU, 'w'));
    const pubs = forcerPubs || semaine % SEO.PUBS_TOUTES_LES === 0;
    const motsSeo = mots.filter(m => m.seo).map(m => m.mot);
    if (motsSeo.length) etat.file.push({ cle: 'serp', acteur: SEO.ACTEUR_SERP, plafond: SEO.PLAFOND_USD.serp, items: motsSeo.length,
      entree: { queries: motsSeo.join('\n'), countryCode: SEO.PAYS, languageCode: SEO.LANGUE, maxPagesPerQuery: 1, mobileResults: false,
        includeUnfilteredResults: false, saveHtml: false, saveHtmlToKeyValueStore: false } });
    if (pubs) {
      const annonceurs = conc.filter(c => c.type === 'concurrent');
      // Pubs Meta : un seul lancement pour tous les concurrents (l'acteur attend des objets { url })
      const urls = annonceurs.filter(c => c.pubs).map(c => ({ url: 'https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=FR&media_type=all&search_type=keyword_unordered&q=' + encodeURIComponent(c.pubs) }));
      if (urls.length) etat.file.push({ cle: 'meta', acteur: SEO.ACTEUR_META, plafond: SEO.PLAFOND_USD.meta, items: SEO.PUBS_PAR_CONCURRENT * urls.length + 30,
        entree: { urls: urls, limitPerSource: SEO.PUBS_PAR_CONCURRENT, count: SEO.PUBS_PAR_CONCURRENT * urls.length, scrapeAdDetails: false,
          'scrapePageAds.activeStatus': 'active', 'scrapePageAds.countryCode': 'FR' } });
      // Google Ads Transparency : un lancement par domaine (l'acteur prend une recherche à la fois)
      const avecDomaine = annonceurs.filter(c => c.domaine);
      avecDomaine.forEach(c => etat.file.push({ cle: 'gads', conc: c.nom, acteur: SEO.ACTEUR_GADS, plafond: SEO.PLAFOND_USD.gads / avecDomaine.length,
        items: SEO.PUBS_PAR_CONCURRENT, entree: { searchQuery: c.domaine, maxResults: SEO.PUBS_PAR_CONCURRENT, region: 'FR' } }));
    }
    seoViderFile_(etat, bilan);
  }
  const actifs = seoRunsActifs_(etat);
  if (actifs) PropertiesService.getScriptProperties().setProperty('SEO_RUNS', JSON.stringify(etat));
  else PropertiesService.getScriptProperties().deleteProperty('SEO_RUNS');
  if (actifs) seoRelancer_('recupererCollecteSeo', 6);
  seoJournal_('SEO : lancement', bilan.join(' · '));
}

/** Lance les relevés en attente tant qu'Apify accepte (limite de robots simultanés du compte gratuit). */
function seoViderFile_(etat, bilan) {
  const lances = {};
  etat.runs = etat.runs || {}; etat.runs.gads = etat.runs.gads || [];
  etat.file = etat.file || [];
  while (etat.file.length) {
    const t = etat.file[0];
    try {
      const id = seoApifyLancer_(t.acteur, t.entree, t.plafond, t.items);
      if (t.cle === 'gads') etat.runs.gads.push({ id: id, conc: t.conc }); else etat.runs[t.cle] = id;
      lances[t.cle] = (lances[t.cle] || 0) + 1;
      etat.file.shift();
    } catch (e) {
      if (/concurrent/i.test(e.message)) break;   // plus de place : on réessaie à la prochaine vérification
      bilan.push((t.cle === 'gads' ? 'Google Ads ' + t.conc : t.cle) + ' en erreur (' + seoCourt_(e.message, 160) + ')');
      etat.file.shift();
    }
  }
  const noms = { serp: 'Google', meta: 'pubs Meta', gads: 'Google Ads' };
  Object.keys(lances).forEach(k => bilan.push(noms[k] + ' lancé' + (k === 'gads' ? ' (' + lances[k] + ' domaines)' : '')));
  if (etat.file.length) bilan.push(etat.file.length + ' relevé(s) en file d\'attente');
}
function seoRunsActifs_(etat) {
  const r = etat.runs || {};
  return !!(r.serp || r.meta || (r.gads && r.gads.length) || (etat.file && etat.file.length));
}

/** Récupère les résultats Apify ; se reprogramme tant que des relevés tournent. */
function recupererCollecteSeo() {
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'recupererCollecteSeo').forEach(t => ScriptApp.deleteTrigger(t));
  const sp = PropertiesService.getScriptProperties();
  const etat = JSON.parse(sp.getProperty('SEO_RUNS') || '{"runs":{}}');
  etat.runs = etat.runs || {};
  const runs = etat.runs, bilan = [];
  const conc = seoConcurrents_(), mots = seoMots_();
  const fini = id => { const s = seoApifyEtat_(id); return ['SUCCEEDED', 'FAILED', 'ABORTED', 'TIMED-OUT'].includes(s.status) ? s : null; };

  if (runs.serp) {
    const s = fini(runs.serp);
    if (s) { if (s.status === 'SUCCEEDED') bilan.push('Google ' + seoTraiterSerp_(seoApifyItems_(s.defaultDatasetId), mots, conc, etat.date) + ' lignes'); else bilan.push('Google : ' + s.status); delete runs.serp; }
  }
  if (runs.gads && runs.gads.length) {
    const reste = [];
    let n = 0;
    runs.gads.forEach(r => {
      const s = fini(r.id);
      if (!s) { reste.push(r); return; }
      if (s.status === 'SUCCEEDED') n += seoTraiterGads_(seoApifyItems_(s.defaultDatasetId), r.conc, etat.date);
    });
    if (n || (!reste.length && !(etat.file || []).some(t => t.cle === 'gads'))) bilan.push('Google Ads ' + n + ' annonces');
    runs.gads = reste;
  }
  if (runs.meta) {
    const s = fini(runs.meta);
    if (s) { if (s.status === 'SUCCEEDED') bilan.push('Meta ' + seoTraiterMeta_(seoApifyItems_(s.defaultDatasetId), conc, etat.date) + ' annonces'); else bilan.push('Meta : ' + s.status); delete runs.meta; }
  }
  seoViderFile_(etat, bilan);
  const enCours = seoRunsActifs_(etat);
  etat.essais = (etat.essais || 0) + 1;
  if (enCours && etat.essais < SEO.ESSAIS_MAX) { sp.setProperty('SEO_RUNS', JSON.stringify(etat)); seoRelancer_('recupererCollecteSeo', etat.file && etat.file.length ? 5 : 10); }
  else { sp.deleteProperty('SEO_RUNS'); if (enCours) bilan.push('abandon après ' + etat.essais + ' essais'); }
  if (bilan.length) seoJournal_('SEO : résultats', bilan.join(' · '));
}

/* ---------- ASO App Store (API publique d'Apple) ---------- */
function seoAsoApple_(mots, conc) {
  const date = seoAujourdhui_(), lignes = [], apps = {};
  const parId = {}; conc.filter(c => c.apple).forEach(c => { parId[c.apple] = c.nom; });
  mots.filter(m => m.aso).forEach((m, i) => {
    if (i) Utilities.sleep(3500); // Apple limite à une vingtaine d'appels par minute
    const url = 'https://itunes.apple.com/search?country=' + SEO.PAYS + '&entity=software&limit=' + SEO.ASO_PROFONDEUR + '&term=' + encodeURIComponent(m.mot);
    const r = seoAppleJson_(url).results || [];
    r.forEach((a, k) => {
      const nom = parId[String(a.trackId)] || '';
      if (k < 20 || nom) lignes.push([date, 'App Store', m.mot, k + 1, a.trackName, String(a.trackId), nom, seoArrondi_(a.averageUserRating, 2), a.userRatingCount || null]);
      if (nom) apps[nom] = a;
    });
  });
  // Fiches des apps suivies (même absentes des recherches)
  conc.filter(c => c.apple && !apps[c.nom]).forEach(c => {
    Utilities.sleep(3500);
    const a = (seoAppleJson_('https://itunes.apple.com/lookup?country=' + SEO.PAYS + '&id=' + c.apple).results || [])[0];
    if (a) apps[c.nom] = a;
  });
  const fiches = Object.keys(apps).map(nom => { const a = apps[nom];
    return [date, 'App Store', nom, a.trackName, String(a.trackId), seoArrondi_(a.averageUserRating, 2), a.userRatingCount || null, a.version || '',
      (a.currentVersionReleaseDate || '').slice(0, 10), seoCourt_(a.releaseNotes || '', 300)]; });
  seoFusionner_(SEO.ASO, SEO_ASO_ENTETE, lignes, r => [r[0], r[1], r[2], r[3]].join('|'));
  seoFusionner_(SEO.APPS, SEO_APPS_ENTETE, fiches, r => [r[0], r[1], r[2]].join('|'));
  return lignes.length + ' positions, ' + fiches.length + ' fiches';
}

/** Appel Apple avec nouvelle tentative : en cas de limite d'appels, Apple répond « Rate limit » au lieu du JSON */
function seoAppleJson_(url) {
  for (let essai = 0; essai < 3; essai++) {
    const res = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
    try { if (res.getResponseCode() === 200) return JSON.parse(res.getContentText()); } catch (e) { /* limite d'appels */ }
    Utilities.sleep(15000 * (essai + 1));
  }
  return {};
}

/* ---------- ASO Google Play (pages publiques) ---------- */
function seoAsoPlay_(mots, conc) {
  const date = seoAujourdhui_(), lignes = [], parId = {};
  conc.filter(c => c.play).forEach(c => { parId[c.play] = c.nom; });
  const fiche = id => {
    const res = UrlFetchApp.fetch('https://play.google.com/store/apps/details?hl=fr&gl=FR&id=' + encodeURIComponent(id), { muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) return null;
    const m = /<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/.exec(res.getContentText());
    if (!m) return null;
    try { const j = JSON.parse(m[1]); const ag = j.aggregateRating || {};
      return { nom: j.name || id, note: seoArrondi_(Number(ag.ratingValue), 2), avis: Number(ag.ratingCount) || null, accroche: j.description || '' }; }
    catch (e) { return null; }
  };
  const cache = {};
  mots.filter(m => m.aso).forEach((m, i) => {
    if (i) Utilities.sleep(1500);
    const res = UrlFetchApp.fetch('https://play.google.com/store/search?c=apps&hl=fr&gl=FR&q=' + encodeURIComponent(m.mot), { muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) return;
    const ids = [], vus = {};
    const re = /details\?id=([A-Za-z0-9._]+)/g; let x;
    const html = res.getContentText();
    while ((x = re.exec(html))) if (!vus[x[1]]) { vus[x[1]] = 1; ids.push(x[1]); }
    ids.slice(0, SEO.ASO_PROFONDEUR).forEach((id, k) => {
      const nom = parId[id] || '';
      if (k < 20 || nom) lignes.push([date, 'Google Play', m.mot, k + 1, id, id, nom, null, null]);
    });
  });
  const fiches = [];
  conc.filter(c => c.play).forEach(c => {
    Utilities.sleep(1200);
    const f = cache[c.play] || fiche(c.play);
    if (f) fiches.push([date, 'Google Play', c.nom, f.nom, c.play, f.note, f.avis, '', '', seoCourt_(f.accroche, 300)]);
  });
  // le nom lisible des apps suivies, à la place de l'identifiant
  const noms = {}; fiches.forEach(f => { noms[f[4]] = f[3]; });
  lignes.forEach(l => { if (noms[l[5]]) l[4] = noms[l[5]]; });
  seoFusionner_(SEO.ASO, SEO_ASO_ENTETE, lignes, r => [r[0], r[1], r[2], r[3]].join('|'));
  seoFusionner_(SEO.APPS, SEO_APPS_ENTETE, fiches, r => [r[0], r[1], r[2]].join('|'));
  return lignes.length + ' positions, ' + fiches.length + ' fiches';
}

/* ---------- Traitement des résultats Apify ---------- */
function seoTraiterSerp_(items, mots, conc, date) {
  const groupe = {}; mots.forEach(m => { groupe[seoNorm_(m.mot)] = m.groupe; });
  const lignes = [], annonces = [];
  items.forEach(it => {
    const q = (it.searchQuery && it.searchQuery.term) || '';
    if (!q) return;
    // Une même page peut sortir deux fois (bloc « Recettes » en haut, puis lien classique) :
    // on garde sa meilleure position avec le titre le plus parlant, pour ne pas la compter double.
    const parUrl = {};
    (it.organicResults || []).filter(o => (o.position || 99) <= 10 && o.url).forEach(o => {
      const k = String(o.url).replace(/[#?].*$/, '').replace(/\/$/, '');
      const d = parUrl[k];
      if (!d) { parUrl[k] = Object.assign({}, o); return; }
      d.position = Math.min(d.position || 99, o.position || 99);
      if (String(o.title || '').length > String(d.title || '').length) d.title = o.title;
      if (String(o.description || '').length > String(d.description || '').length) d.description = o.description;
    });
    Object.keys(parUrl).map(k => parUrl[k]).sort((x, y) => x.position - y.position).forEach(o => {
      const dom = seoDomaine_(o.url);
      lignes.push([date, q, groupe[seoNorm_(q)] || '', 'organique', o.position, dom, seoConcurrentDe_(dom, conc), o.url || '', seoCourt_(o.title, 200), seoCourt_(o.description, 300)]);
    });
    (it.paidResults || []).forEach((p, k) => {
      const dom = seoDomaine_(p.url || p.displayedUrl), nom = seoConcurrentDe_(dom, conc);
      lignes.push([date, q, groupe[seoNorm_(q)] || '', 'annonce', p.adPosition || k + 1, dom, nom, p.url || '', seoCourt_(p.title, 200), seoCourt_(p.description, 300)]);
      annonces.push(['google_recherche', seoHash_(q + '|' + dom + '|' + (p.title || '')), nom, dom, 'texte', seoCourt_(p.title, 200), seoCourt_(p.description, 400),
        p.url || '', date, date, null, 'Recherche Google', q, date]);
    });
  });
  seoFusionner_(SEO.SERP, SEO_SERP_ENTETE, lignes, r => [r[0], r[1], r[3], r[4]].join('|'));
  if (annonces.length) seoFusionnerAnnonces_(annonces);
  return lignes.length;
}

function seoTraiterGads_(items, nom, date) {
  const l = items.map(a => {
    const debut = seoDate_(a.firstShown), fin = seoDate_(a.lastShown);
    return ['google_ads', String(a.creativeId || a.adUrl || ''), nom, a.advertiserName || '', String(a.adFormat || '').toLowerCase(), '', '',
      a.adUrl || a.previewUrl || '', debut, fin, Number(a.approxDaysShown) || seoJours_(debut, fin), 'Google', '', date];
  }).filter(r => r[1]);
  seoFusionnerAnnonces_(l);
  return l.length;
}

function seoTraiterMeta_(items, conc, date) {
  const cibles = conc.filter(c => c.pubs).map(c => ({ nom: c.nom, n: seoNorm_(c.pubs) }));
  const v = (o, ...cles) => { for (const k of cles) { const parts = k.split('.'); let x = o; for (const p of parts) x = x == null ? x : x[p]; if (x !== undefined && x !== null && x !== '') return x; } return ''; };
  const l = [];
  items.forEach(a => {
    const page = String(v(a, 'page_name', 'pageName', 'snapshot.page_name', 'snapshot.pageName'));
    const c = cibles.find(x => seoNorm_(page).includes(x.n));
    if (!c) return; // une recherche par mot-clé ramène aussi d'autres annonceurs
    const corps = v(a, 'snapshot.body.text', 'snapshot.body.markup.__html', 'snapshot.body', 'body', 'adText', 'ad_creative_bodies');
    const debut = seoDate_(v(a, 'start_date', 'startDate', 'ad_delivery_start_time', 'start_date_formatted'));
    const finBrute = v(a, 'end_date', 'endDate', 'ad_delivery_stop_time');
    const actif = String(v(a, 'is_active', 'isActive')) !== 'false';
    const fin = actif ? date : seoDate_(finBrute) || date;
    const plates = v(a, 'publisher_platform', 'publisherPlatform', 'publisher_platforms');
    l.push(['meta', String(v(a, 'ad_archive_id', 'adArchiveID', 'adArchiveId', 'adid', 'id')), c.nom, page,
      String(v(a, 'snapshot.display_format', 'snapshot.displayFormat', 'display_format') || '').toLowerCase(),
      seoCourt_(seoTexte_(v(a, 'snapshot.title', 'title', 'snapshot.cards.0.title')), 200), seoCourt_(seoTexte_(Array.isArray(corps) ? corps[0] : corps), 500),
      String(v(a, 'snapshot.link_url', 'snapshot.linkUrl', 'link_url', 'snapshot.cards.0.link_url')), debut, fin, seoJours_(debut, fin),
      (Array.isArray(plates) ? plates : String(plates || '').split(',')).map(x => String(x).trim().toLowerCase()).filter(Boolean).join(', '), '', date]);
  });
  seoFusionnerAnnonces_(l.filter(r => r[1]));
  return l.length;
}

/* ==========================================================================
   API POUR LE DASHBOARD (action=seo, code équipe)
   ========================================================================== */
function apiSeo_(q) {
  if (!cleValide_(q.key)) return apiReponse_({ ok: false, erreur: 'code' });
  const depuis = seoAujourdhui_(-120);
  const lire = (nom, n) => { const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(nom); return sh && sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, n).getValues() : []; };
  const d = x => seoDate_(x);
  return apiReponse_({
    ok: true, maj: Utilities.formatDate(new Date(), AUTO.FUSEAU, "yyyy-MM-dd'T'HH:mm"), apify: !!PropertiesService.getScriptProperties().getProperty('APIFY_TOKEN'),
    motscles: seoMots_(), concurrents: seoConcurrents_(),
    serp: lire(SEO.SERP, 10).map(r => [d(r[0]), String(r[1]), String(r[2]), String(r[3]), Number(r[4]), String(r[5]), String(r[6]), String(r[7]), String(r[8]), String(r[9]).slice(0, 200)]).filter(r => r[0] >= depuis),
    aso: lire(SEO.ASO, 9).map(r => [d(r[0]), String(r[1]), String(r[2]), Number(r[3]), String(r[4]), String(r[5]), String(r[6]), seoNum_(r[7]), seoNum_(r[8])]).filter(r => r[0] >= depuis),
    apps: lire(SEO.APPS, 10).map(r => [d(r[0]), String(r[1]), String(r[2]), String(r[3]), String(r[4]), seoNum_(r[5]), seoNum_(r[6]), String(r[7]), d(r[8]), String(r[9]).slice(0, 200)]).filter(r => r[0] >= depuis),
    annonces: lire(SEO.ADS, 14).map(r => [String(r[0]), String(r[1]), String(r[2]), String(r[3]), String(r[4]), String(r[5]), String(r[6]).slice(0, 300), String(r[7]), d(r[8]), d(r[9]), seoNum_(r[10]), String(r[11]), String(r[12]), d(r[13])])
      .filter(r => (r[9] || r[13]) >= depuis),
  });
}

/* ==========================================================================
   OUTILS
   ========================================================================== */
function seoMots_() {
  return seoLignes_(SEO.MOTS, 5).filter(r => r[0] && seoOui_(r[4])).map(r => ({ mot: String(r[0]).trim(), groupe: String(r[1] || '').trim().toLowerCase(), seo: seoOui_(r[2]), aso: seoOui_(r[3]) }));
}
function seoConcurrents_() {
  return seoLignes_(SEO.CONC, 7).filter(r => r[0] && seoOui_(r[6])).map(r => ({ nom: String(r[0]).trim(), type: String(r[1] || 'concurrent').trim().toLowerCase(),
    domaine: String(r[2] || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, ''), apple: String(r[3] || '').trim(), play: String(r[4] || '').trim(), pubs: String(r[5] || '').trim() }));
}
function seoLignes_(nom, n) { const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(nom); return sh && sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, n).getValues() : []; }
const seoOui_ = v => !/^(non|no|0|false|faux)$/i.test(String(v || '').trim()) && String(v || '').trim() !== '';
const seoNum_ = v => (v === '' || v === null || v === undefined || isNaN(Number(v)) ? null : Number(v));
const seoArrondi_ = (v, d) => (v === null || v === undefined || !isFinite(v) ? null : Math.round(v * Math.pow(10, d)) / Math.pow(10, d));
function seoNorm_(s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim(); }
function seoCourt_(s, n) { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; }
function seoTexte_(s) { return String(s || '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&#039;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/\{\{[^}]*\}\}/g, '').replace(/\s+/g, ' ').trim(); }
function seoHash_(s) { return Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, s).map(b => ('0' + ((b + 256) % 256).toString(16)).slice(-2)).join('').slice(0, 16); }
function seoDomaine_(u) { const m = /^(?:https?:\/\/)?([^/?#]+)/i.exec(String(u || '').trim()); return m ? m[1].toLowerCase().replace(/^www\./, '') : ''; }
function seoConcurrentDe_(dom, conc) { const c = conc.find(x => x.domaine && (dom === x.domaine || dom.endsWith('.' + x.domaine))); return c ? c.nom : ''; }
function seoAujourdhui_(dec) { const d = new Date(Utilities.formatDate(new Date(), AUTO.FUSEAU, 'yyyy-MM-dd') + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + (dec || 0)); return d.toISOString().slice(0, 10); }
/** Date du Sheet, ISO, timestamp Unix (secondes ou ms) ou texte -> 'AAAA-MM-JJ' */
function seoDate_(x) {
  if (x === null || x === undefined || x === '') return '';
  if (Object.prototype.toString.call(x) === '[object Date]') return isNaN(x) ? '' : Utilities.formatDate(x, AUTO.FUSEAU, 'yyyy-MM-dd');
  if (typeof x === 'number' || /^\d{9,13}$/.test(String(x))) { const n = Number(x); return Utilities.formatDate(new Date(n < 1e11 ? n * 1000 : n), AUTO.FUSEAU, 'yyyy-MM-dd'); }
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(x));
  if (m) return m[1] + '-' + m[2] + '-' + m[3];
  const d = new Date(String(x));
  return isNaN(d) ? '' : Utilities.formatDate(d, AUTO.FUSEAU, 'yyyy-MM-dd');
}
function seoJours_(a, b) { if (!a || !b) return null; return Math.max(1, Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 86400000) + 1); }

/** Ajoute ou remplace des lignes (clé), garde l'historique sur GARDER_JOURS, réécrit l'onglet d'un coup. */
function seoFusionner_(nom, entete, nouvelles, cle) {
  if (!nouvelles.length) return;
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(nom);
  if (!sh) { sh = ss.insertSheet(nom); sh.setFrozenRows(1); }
  const lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    const anciennes = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, entete.length).getValues() : [];
    const limite = seoAujourdhui_(-SEO.GARDER_JOURS), index = {}, out = [];
    anciennes.forEach(r => { r[0] = seoDate_(r[0]) || r[0]; if (String(r[0]) < limite && /^\d{4}-/.test(String(r[0]))) return; index[cle(r)] = out.length; out.push(r); });
    nouvelles.forEach(r => { const k = cle(r); if (k in index) out[index[k]] = r; else { index[k] = out.length; out.push(r); } });
    const propres = out.map(r => r.map(v => (typeof v === 'string' && /^[=+\-@]/.test(v) ? "'" + v : v === null || v === undefined ? '' : v)));
    sh.getRange(1, 1, 1, entete.length).setValues([entete]).setFontWeight('bold');
    if (sh.getMaxRows() < propres.length + 1) sh.insertRowsAfter(sh.getMaxRows(), propres.length + 1 - sh.getMaxRows());
    // Identifiants d'annonces (Meta : 16 chiffres) gardés en texte, sinon le Sheet les affiche en 1,66E+15
    if (nom === SEO.ADS) { propres.forEach(r => { r[1] = String(r[1]); }); sh.getRange(2, 2, propres.length, 1).setNumberFormat('@'); }
    sh.getRange(2, 1, propres.length, entete.length).setValues(propres);
    const reste = sh.getLastRow() - propres.length - 1;
    if (reste > 0) sh.getRange(propres.length + 2, 1, reste, entete.length).clearContent();
  } finally { lock.releaseLock(); }
}
/** Annonces : une ligne par annonce (source + id). On garde la première date vue et on prolonge la dernière. */
function seoFusionnerAnnonces_(lignes) {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SEO.ADS);
  const anciennes = {};
  if (sh && sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, SEO_ADS_ENTETE.length).getValues().forEach(r => { anciennes[r[0] + '|' + r[1]] = r; });
  lignes.forEach(r => {
    const a = anciennes[r[0] + '|' + r[1]];
    if (a) {
      const debut = [seoDate_(a[8]), r[8]].filter(Boolean).sort()[0] || r[8];
      const fin = [seoDate_(a[9]), r[9]].filter(Boolean).sort().pop() || r[9];
      r[8] = debut; r[9] = fin; r[10] = seoJours_(debut, fin) || r[10];
      if (r[0] === 'google_recherche' && a[12] && String(a[12]).indexOf(r[12]) < 0) r[12] = seoCourt_(a[12] + ', ' + r[12], 300);
    }
  });
  seoFusionner_(SEO.ADS, SEO_ADS_ENTETE, lignes, r => r[0] + '|' + r[1]);
}

/* ---------- Apify ---------- */
function seoApifyFetch_(chemin, opts) {
  const token = PropertiesService.getScriptProperties().getProperty('APIFY_TOKEN');
  const res = UrlFetchApp.fetch('https://api.apify.com/v2' + chemin, Object.assign({ muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + token } }, opts || {}));
  const j = JSON.parse(res.getContentText() || '{}');
  if (res.getResponseCode() >= 400) throw new Error((j.error && j.error.message) || 'HTTP ' + res.getResponseCode());
  return j;
}
function seoApifyLancer_(acteur, entree, plafondUsd, maxItems) {
  let plafond = Math.max(0.01, Math.round(plafondUsd * 100) / 100);
  for (let essai = 0; ; essai++) {
    const qs = '?maxTotalChargeUsd=' + plafond + (maxItems ? '&maxItems=' + maxItems : '');
    try { return seoApifyFetch_('/acts/' + acteur + '/runs' + qs, { method: 'post', contentType: 'application/json', payload: JSON.stringify(entree) }).data.id; }
    catch (e) {
      // Certains robots refusent un plafond trop bas : on reprend leur minimum (jusqu'à 1 $), le nombre de résultats reste limité
      const m = /minimum of \$\s*([\d.]+)/i.exec(e.message);
      if (essai === 0 && m && Number(m[1]) > plafond && Number(m[1]) <= 1) { plafond = Number(m[1]); continue; }
      throw e;
    }
  }
}
function seoApifyEtat_(id) { return seoApifyFetch_('/actor-runs/' + id).data; }
function seoApifyItems_(dataset) { return seoApifyFetch_('/datasets/' + dataset + '/items?clean=true&format=json&limit=2000'); }

function seoRelancer_(fn, minutes) {
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === fn).forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger(fn).timeBased().after(minutes * 60 * 1000).create();
}
function seoJournal_(action, detail) {
  if (typeof journal_ === 'function') journal_(action, /erreur/.test(detail) ? 'Avertissement' : 'OK', 0, detail);
  else Logger.log(action + ' · ' + detail);
}
