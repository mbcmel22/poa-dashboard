/* ============================================================
   POA Dashboard · Page SEO & SEA
   Données : action=seo de l'Apps Script (fichier SEO), relevées chaque dimanche.
   SEO Google (top 10 + annonces), ASO App Store / Google Play, pubs Google et Meta.
   ============================================================ */

const SEOD = { data: null, loading: false, error: null, store: 'App Store', groupe: 'tous', pubConc: 'tous' };

/* Part de clics estimée par position Google (moyennes publiques de CTR organique) */
const CTR_POS = [0, 0.28, 0.15, 0.10, 0.07, 0.05, 0.04, 0.03, 0.025, 0.02, 0.015];
const GROUPES_SEO = { territoire: 'Plats préférés, en mieux', app: 'Intention « app »', veille: 'Discours concurrent', marque: 'Marque POA' };
const SEO_COULEURS = ['#BF5223', '#2a78d6', '#1baf7a', '#eda100', '#e87ba4', '#008300', '#6250d6', '#8a5a44', '#4f7f8f'];

async function chargerSeo() {
  if (!notesActives() || !ls.get('poa-cmt-key')) { SEOD.data = null; rendreSeo(); return; }
  SEOD.loading = true; rendreSeo();
  try {
    const ctrl = new AbortController(), t = setTimeout(() => ctrl.abort(), 30000);
    let res;
    try { res = await fetch(`${CONFIG.COMMENTS_API}?action=seo&key=${encodeURIComponent(ls.get('poa-cmt-key'))}&_=${Date.now()}`, { signal: ctrl.signal }); }
    finally { clearTimeout(t); }
    const j = await res.json();
    if (!j.ok) throw new Error(j.erreur || 'erreur');
    if (!j.serp) throw new Error('script'); // l'action seo n'est pas encore branchée dans doGet
    SEOD.data = lireSeo(j); SEOD.error = null;
  } catch (e) {
    SEOD.error = e.message === 'code' ? 'code' : e.message === 'script' ? 'script' : 'reseau';
    console.error('SEO :', e);
  }
  SEOD.loading = false;
  rendreSeo();
}

function lireSeo(j) {
  const conc = j.concurrents || [];
  const couleurs = {};
  const ordre = conc.slice().sort((a, b) => (a.type === 'nous' ? -1 : b.type === 'nous' ? 1 : 0));
  ordre.forEach((c, i) => { couleurs[c.nom] = (typeof INTEL !== 'undefined' && INTEL.data && INTEL.data.couleurs[c.nom]) || SEO_COULEURS[i % SEO_COULEURS.length]; });
  const serp = (j.serp || []).map(r => ({ d: r[0], kw: r[1], groupe: r[2], type: r[3], pos: r[4], dom: r[5], conc: r[6], url: r[7], titre: r[8], desc: r[9] }));
  const aso = (j.aso || []).map(r => ({ d: r[0], store: r[1], kw: r[2], pos: r[3], app: r[4], id: r[5], conc: r[6], note: r[7], avis: r[8] }));
  const apps = (j.apps || []).map(r => ({ d: r[0], store: r[1], conc: r[2], app: r[3], id: r[4], note: r[5], avis: r[6], version: r[7], maj: r[8], accroche: r[9] }));
  const annonces = (j.annonces || []).map(r => ({ src: r[0], id: r[1], conc: r[2], annonceur: r[3], format: r[4], titre: r[5], texte: r[6], lien: r[7], debut: r[8], fin: r[9], jours: r[10], plates: r[11], kw: r[12], releve: r[13] }));
  const dates = t => [...new Set(t.map(x => x.d))].sort();
  return { maj: j.maj, apify: j.apify, motscles: j.motscles || [], conc, couleurs, serp, aso, apps, annonces, joursSerp: dates(serp), joursAso: dates(aso) };
}

/* ---------- Calculs ---------- */
const seoDernier = jours => jours[jours.length - 1] || null;
const seoAvant = jours => jours[jours.length - 2] || null;

function partDeVoix(jour, groupe) {
  const D = SEOD.data, l = D.serp.filter(x => x.d === jour && x.type === 'organique' && (groupe === 'tous' || x.groupe === groupe));
  const total = sum(l.map(x => CTR_POS[x.pos] || 0)) || 0;
  const par = {};
  l.forEach(x => { const k = x.conc || 'Autres sites'; par[k] = (par[k] || 0) + (CTR_POS[x.pos] || 0); });
  return { total, parts: Object.entries(par).map(([k, v]) => ({ nom: k, v: total ? v / total : 0 })).sort((a, b) => b.v - a.v), mots: new Set(l.map(x => x.kw)).size };
}
function meilleurePos(jour, kw, nom, type = 'organique') {
  const l = SEOD.data.serp.filter(x => x.d === jour && x.kw === kw && x.conc === nom && x.type === type);
  return l.length ? Math.min(...l.map(x => x.pos)) : null;
}
function motsSuivis(groupe) {
  return SEOD.data.motscles.filter(m => m.seo && (groupe === 'tous' || m.groupe === groupe));
}
const concSeo = () => SEOD.data.conc.filter(c => c.domaine);
const concApps = () => SEOD.data.conc.filter(c => c.apple || c.play);
const concPubs = () => SEOD.data.conc.filter(c => c.type === 'concurrent');

function territoiresLibres(jour) {
  const apps = new Set(SEOD.data.conc.filter(c => c.type === 'concurrent').map(c => c.nom));
  return motsSuivis('territoire').map(m => {
    const top = SEOD.data.serp.filter(x => x.d === jour && x.kw === m.mot && x.type === 'organique').sort((a, b) => a.pos - b.pos);
    return { kw: m.mot, top, libre: top.length && !top.some(x => apps.has(x.conc)) };
  }).filter(x => x.libre);
}

function seoInsights() {
  const D = SEOD.data, j = seoDernier(D.joursSerp), out = [];
  if (j) {
    const pv = partDeVoix(j, 'tous'), lead = pv.parts.find(p => p.nom !== 'Autres sites');
    if (lead) out.push(['info', `<b>${escapeHtml(lead.nom)}</b> capte ${pct(lead.v, 0)} des clics estimés sur nos ${pv.mots} mots-clés : c’est le site à battre sur Google.`]);
    const libres = territoiresLibres(j);
    if (libres.length) out.push(['good', `<b>${libres.length} recette${libres.length > 1 ? 's' : ''} « en mieux » sans aucune app concurrente dans le top 10</b> (${libres.slice(0, 4).map(x => `« ${escapeHtml(x.kw)} »`).join(', ')}) : un article ou une page par recette sur poa-food.fr peut s’y installer.`]);
    const pubs = D.serp.filter(x => x.d === j && x.type === 'annonce');
    if (pubs.length) {
      const qui = {}; pubs.forEach(x => { const k = x.conc || x.dom; qui[k] = (qui[k] || 0) + 1; });
      const top = Object.entries(qui).sort((a, b) => b[1] - a[1])[0];
      out.push(['warn', `Des annonces Google apparaissent sur ${new Set(pubs.map(x => x.kw)).size} de nos mots-clés. <b>${escapeHtml(top[0])}</b> est le plus présent (${top[1]} annonce${top[1] > 1 ? 's' : ''}) : ces requêtes ont une vraie valeur commerciale.`]);
    } else out.push(['good', 'Aucune annonce Google sur nos mots-clés au dernier relevé : le terrain payant est libre, un petit budget Google Ads y serait peu cher.']);
    const poa = D.serp.filter(x => x.d === j && x.conc === 'POA' && x.type === 'organique');
    if (!poa.length) out.push(['warn', 'POA n’apparaît encore dans aucun top 10 : normal tant que poa-food.fr n’est pas en ligne. Avant la mise en ligne, prévois une balise title et une meta description par page, et une page par recette phare.']);
  }
  const longues = D.annonces.filter(a => a.src !== 'google_recherche' && a.jours >= 30).sort((a, b) => b.jours - a.jours);
  if (longues.length) {
    const a = longues[0];
    out.push(['info', `<b>${escapeHtml(a.conc)}</b> diffuse une annonce ${a.src === 'meta' ? 'Meta' : 'Google'} depuis ${a.jours} jours${a.texte ? ` (« ${escapeHtml(court(a.texte, 90))} »)` : ''}. Une pub qui dure est presque toujours une pub rentable : c’est l’angle à étudier.`]);
  }
  const fiches = dernieresFiches('App Store').concat(dernieresFiches('Google Play'));
  const vit = fiches.filter(f => f.dAvis !== null && f.jours).map(f => ({ ...f, parSem: f.dAvis / (f.jours / 7) })).sort((a, b) => b.parSem - a.parSem)[0];
  if (vit && vit.parSem > 0) out.push(['info', `Sur ${vit.store}, <b>${escapeHtml(vit.conc)}</b> gagne le plus d’avis (${fr(vit.parSem, 0)} par semaine) : c’est l’app qui recrute le plus en ce moment.`]);
  return out;
}

function dernieresFiches(store) {
  const l = SEOD.data.apps.filter(a => a.store === store), jours = [...new Set(l.map(a => a.d))].sort();
  const j = seoDernier(jours), p = seoAvant(jours);
  return l.filter(a => a.d === j).map(a => {
    const prev = p ? l.find(x => x.d === p && x.conc === a.conc) : null;
    return { ...a, dAvis: prev && a.avis !== null && prev.avis !== null ? a.avis - prev.avis : null, jours: prev ? joursEntre(p, j) : null };
  }).sort((a, b) => (b.avis ?? -1) - (a.avis ?? -1));
}

/* ---------- Affichage ---------- */
function etatSeo(el) {
  const bouton = '<button type="button" class="btn btn-light" data-intel-code>Saisir le code équipe</button>';
  let html = null;
  if (!notesActives()) html = emptyState('SEO non activé', 'Ajoute COMMENTS_API dans config.js');
  else if (!ls.get('poa-cmt-key')) html = `<div class="notes-lock-inline">${emptyState('SEO & SEA réservé à l’équipe', 'Saisis le code équipe (le même que pour les notes)')}${bouton}</div>`;
  else if (SEOD.loading && !SEOD.data) html = '<div class="intel-loading"><span class="spinner"></span>Chargement…</div>';
  else if (SEOD.error === 'script') html = emptyState('Script à mettre à jour', 'Ajoute le fichier SEO dans Apps Script, la ligne action=seo dans doGet, puis crée une nouvelle version du déploiement');
  else if (SEOD.error === 'code') html = `<div class="notes-lock-inline">${emptyState('Code équipe refusé', 'Vérifie-le puis saisis-le à nouveau')}${bouton}</div>`;
  else if (SEOD.error && !SEOD.data) html = emptyState('Données injoignables', 'Vérifie ta connexion puis clique sur Actualiser');
  else if (!SEOD.data) html = '<div class="intel-loading"><span class="spinner"></span>Chargement…</div>';
  if (html === null) return true;
  el.innerHTML = `<div class="card">${html}</div>`;
  return false;
}

const posCell = (p, prev) => {
  if (p === null) return '<td class="num na seo-pos">·</td>';
  const cls = p <= 3 ? 'p-top' : p <= 10 ? 'p-mid' : 'p-low';
  const evo = prev === undefined ? '' : prev === null ? '<i class="evo up" title="Nouveau">new</i>' : prev > p ? `<i class="evo up" title="Gagne ${prev - p} place(s)">▲${prev - p}</i>` : prev < p ? `<i class="evo down" title="Perd ${p - prev} place(s)">▼${p - prev}</i>` : '';
  return `<td class="num seo-pos" data-sort="${p}"><span class="pos ${cls}">${p}</span>${evo}</td>`;
};

function rendreSeo() {
  const el = $('seo-root');
  if (!el || !etatSeo(el)) return;
  const D = SEOD.data, j = seoDernier(D.joursSerp), jp = seoAvant(D.joursSerp), g = SEOD.groupe;
  const vide = !D.serp.length && !D.aso.length && !D.annonces.length;
  if (vide) {
    el.innerHTML = `<div class="card">${emptyState('Pas encore de relevé SEO', D.apify ? 'Le premier relevé arrive dimanche vers 3 h, ou lance testerSeo dans Apps Script' : 'Ajoute APIFY_TOKEN dans les propriétés du script, puis lance testerSeo')}</div>`;
    return;
  }
  const pv = j ? partDeVoix(j, g) : null, pvPrev = jp ? partDeVoix(jp, g) : null;
  const ins = seoInsights();
  const pubsMeta = D.annonces.filter(a => a.src === 'meta'), pubsG = D.annonces.filter(a => a.src === 'google_ads');
  const leader = pv && pv.parts.find(p => p.nom !== 'Autres sites');
  const poa = pv && pv.parts.find(p => p.nom === 'POA');
  const ficheAS = dernieresFiches('App Store');
  const meilleureNote = ficheAS.concat(dernieresFiches('Google Play')).filter(f => f.note !== null).sort((a, b) => b.note - a.note)[0];

  el.innerHTML = `
    <p class="note seo-maj">Relevés chaque dimanche${j ? ` · Google au ${dayLabel(j)}` : ''}${D.joursAso.length ? ` · stores au ${dayLabel(seoDernier(D.joursAso))}` : ''}. Cette page montre le dernier relevé comparé au précédent, quelle que soit la période choisie en haut.</p>
    <div class="tiles">
      ${tileTexte('Leader Google', leader ? leader.nom : null, leader ? `${pct(leader.v, 0)} des clics estimés` : 'Pas de relevé Google', leader ? D.couleurs[leader.nom] : null)}
      ${tileTexte('Part de voix POA', poa ? pct(poa.v, 1) : '0 %', poa ? 'sur nos mots-clés' : 'Site pas encore en ligne', '#BF5223')}
      ${tileTexte('Meilleure note store', meilleureNote ? `${fr(meilleureNote.note, 2)} ★` : null, meilleureNote ? `${escapeHtml(meilleureNote.conc)} · ${meilleureNote.store}` : '')}
      ${tileTexte('Pubs actives relevées', fr(pubsMeta.filter(a => a.fin && joursEntre(a.fin, aujourdhui()) <= 21).length + pubsG.filter(a => a.fin && joursEntre(a.fin, aujourdhui()) <= 21).length), `${fr(pubsMeta.length)} Meta · ${fr(pubsG.length)} Google`)}
    </div>

    ${ins.length ? `<div class="card"><div class="card-head"><h2>Ce qu’il faut retenir</h2><span class="card-hint">Analyse automatique du dernier relevé</span></div>
      <ul class="signaux">${ins.map(([n, t]) => `<li class="sig-${n}">${statusHtml(n === 'info' ? 'none' : n, { good: 'Opportunité', warn: 'Vigilance', info: 'À savoir' }[n])}<span>${t}</span></li>`).join('')}</ul></div>` : ''}

    <div class="chips seo-groupes" role="group" aria-label="Groupe de mots-clés">
      ${[['tous', 'Tous les mots-clés'], ...Object.entries(GROUPES_SEO)].map(([k, l]) => `<button type="button" class="chip ${g === k ? 'on' : ''}" data-seo-g="${k}">${l}</button>`).join('')}
    </div>

    <div class="grid g-2">
      <div class="card">
        <div class="card-head"><h2>Part de voix sur Google</h2><span class="card-hint">Clics estimés selon la position · ${pv ? plur(pv.mots, 'mot-clé', 'mots-clés') : ''}</span></div>
        <div class="chart" id="wrap-seo-pdv"></div>
        <p class="note">Chaque position vaut une part de clics (n°1 ≈ 28 %, n°10 ≈ 1,5 %). « Autres sites » regroupe les blogs et médias non suivis.</p>
      </div>
      <div class="card">
        <div class="card-head"><h2>Évolution de la part de voix</h2><span class="card-hint">Un point par relevé</span></div>
        <div class="chart" id="wrap-seo-evo"></div>
      </div>
    </div>

    <div class="card">
      <div class="card-head rp-keep"><h2>Positions Google par mot-clé</h2><span class="card-hint">Meilleure position de chaque site dans le top 10${jp ? ` · flèches : évolution depuis le ${dayShort(jp)}` : ''}</span></div>
      <div class="table-wrap">${tablePositions(j, jp, g)}</div>
      <p class="note">Vert : top 3. Orange : 4 à 10. Clique sur un en-tête pour trier.</p>
    </div>

    ${g === 'tous' || g === 'territoire' ? blocTerritoires(j) : ''}

    <div class="card">
      <div class="card-head rp-keep"><h2>ASO : classement dans les stores</h2>
        <div class="net-tabs net-tabs-sm" role="tablist">${['App Store', 'Google Play'].map(s => `<button type="button" class="net-tab ${SEOD.store === s ? 'active' : ''}" data-seo-store="${s}" role="tab" aria-selected="${SEOD.store === s}">${s}</button>`).join('')}</div></div>
      <div class="app-cards">${ficheCards(SEOD.store)}</div>
      <div class="table-wrap">${tableAso(SEOD.store)}</div>
      <p class="note">Position de chaque app dans les résultats de recherche du store (suivie jusqu’à la 50e place). Les avis gagnés d’une semaine à l’autre donnent une idée des téléchargements.</p>
    </div>

    <div class="card">
      <div class="card-head rp-keep"><h2>Annonces Google sur nos mots-clés</h2><span class="card-hint">Qui paie pour apparaître au-dessus des résultats</span></div>
      ${tableAnnoncesSerp(j)}
    </div>

    <div class="card">
      <div class="card-head rp-keep"><h2>Publicités des concurrents</h2><span class="card-hint">Meta Ad Library (France) et Google Ads Transparency Center, relevés toutes les deux semaines</span></div>
      <div class="table-wrap">${tablePubs()}</div>
      <div class="chips seo-pubconc" role="group" aria-label="Concurrent">${[['tous', 'Tous'], ...concPubs().map(c => [c.nom, c.nom])].map(([k, l]) => `<button type="button" class="chip ${SEOD.pubConc === k ? 'on' : ''}" data-seo-pc="${escapeHtml(k)}">${escapeHtml(l)}</button>`).join('')}</div>
      <div class="ad-grid">${cartesPubs()}</div>
      <p class="note">Une annonce qui tourne depuis plus de 30 jours est en général rentable pour l’annonceur : regarde son angle, son accroche et son format.</p>
    </div>`;

  dessinerSeo(j, g);
}

function tablePositions(j, jp, g) {
  if (!j) return emptyState('Pas encore de relevé Google', 'Il arrive avec le prochain relevé du dimanche');
  const cs = concSeo(), mots = motsSuivis(g);
  return `<table class="compact seo-table"><thead><tr><th>Mot-clé</th><th>N°1 actuel</th>${cs.map(c => `<th class="num"><span class="sw-inline" style="background:${SEOD.data.couleurs[c.nom]}"></span>${escapeHtml(c.nom)}</th>`).join('')}</tr></thead><tbody>
    ${mots.map(m => {
      const n1 = SEOD.data.serp.find(x => x.d === j && x.kw === m.mot && x.type === 'organique' && x.pos === 1);
      return `<tr><td><b>${escapeHtml(m.mot)}</b><span class="muted-sm">${escapeHtml(GROUPES_SEO[m.groupe] || m.groupe)}</span></td>
        <td>${n1 ? lienExt(n1.url, escapeHtml(n1.conc || n1.dom)) : '·'}</td>
        ${cs.map(c => posCell(meilleurePos(j, m.mot, c.nom), jp ? meilleurePos(jp, m.mot, c.nom) : undefined)).join('')}</tr>`;
    }).join('')}</tbody></table>`;
}

function blocTerritoires(j) {
  if (!j) return '';
  const l = territoiresLibres(j);
  return `<div class="card"><div class="card-head"><h2>Territoires libres pour POA</h2><span class="card-hint">Recettes « en mieux » où aucune app concurrente n’est dans le top 10</span></div>
    ${l.length ? `<ul class="terr-list">${l.map(x => `<li><b>${escapeHtml(x.kw)}</b><span>Top 3 actuel : ${x.top.slice(0, 3).map(t => lienExt(t.url, escapeHtml(t.conc || t.dom))).join(', ')}</span></li>`).join('')}</ul>
      <p class="note">Ces requêtes sont tenues par des sites de recettes classiques, sans angle « version plus saine ». Une page par recette sur poa-food.fr (titre « Lasagnes healthy : la version POA, xx kcal »), avec la recette complète, est la meilleure façon d’y entrer.</p>`
      : '<p class="muted">Toutes les recettes suivies ont au moins une app concurrente dans le top 10.</p>'}</div>`;
}

function ficheCards(store) {
  const l = dernieresFiches(store);
  if (!l.length) return `<p class="muted">Pas encore de fiche ${escapeHtml(store)}.</p>`;
  return l.map(f => `<div class="app-card" style="--ac:${SEOD.data.couleurs[f.conc] || INTEL_AUTRE}">
    <div class="app-nom"><span class="sw-inline" style="background:${SEOD.data.couleurs[f.conc] || INTEL_AUTRE}"></span><b>${escapeHtml(f.conc)}</b></div>
    <div class="app-note">${f.note === null ? '·' : `${fr(f.note, 2)} <span>★</span>`}</div>
    <div class="app-meta">${f.avis === null ? '·' : `${fr(f.avis)} avis`}${f.dAvis !== null ? ` <span class="${f.dAvis > 0 ? 'good-txt' : ''}">${signe(f.dAvis)}${fr(f.dAvis)}</span>` : ''}</div>
    ${f.maj ? `<div class="app-meta">Mise à jour : ${dayShort(f.maj)}${f.version ? ` · v${escapeHtml(f.version)}` : ''}</div>` : ''}
  </div>`).join('');
}

function tableAso(store) {
  const D = SEOD.data, jours = [...new Set(D.aso.filter(a => a.store === store).map(a => a.d))].sort();
  const j = seoDernier(jours), jp = seoAvant(jours);
  if (!j) return '';
  const cs = concApps().filter(c => (store === 'App Store' ? c.apple : c.play));
  const mots = D.motscles.filter(m => m.aso);
  const pos = (d, kw, nom) => { const x = D.aso.find(a => a.d === d && a.store === store && a.kw === kw && a.conc === nom); return x ? x.pos : null; };
  return `<table class="compact seo-table"><thead><tr><th>Recherche dans le store</th><th>N°1 actuel</th>${cs.map(c => `<th class="num">${escapeHtml(c.nom)}</th>`).join('')}</tr></thead><tbody>
    ${mots.map(m => { const n1 = D.aso.find(a => a.d === j && a.store === store && a.kw === m.mot && a.pos === 1);
      return `<tr><td><b>${escapeHtml(m.mot)}</b></td><td>${n1 ? escapeHtml(court(n1.app, 34)) : '·'}</td>${cs.map(c => posCell(pos(j, m.mot, c.nom), jp ? pos(jp, m.mot, c.nom) : undefined)).join('')}</tr>`; }).join('')}
  </tbody></table>`;
}

function tableAnnoncesSerp(j) {
  if (!j) return '<p class="muted">Pas encore de relevé Google.</p>';
  const l = SEOD.data.serp.filter(x => x.d === j && x.type === 'annonce');
  if (!l.length) return '<p class="muted">Aucune annonce sur nos mots-clés au dernier relevé.</p>';
  const par = {}; l.forEach(x => { (par[x.kw] ||= []).push(x); });
  return `<div class="table-wrap"><table class="compact"><thead><tr><th>Mot-clé</th><th>Annonceur</th><th>Annonce</th></tr></thead><tbody>
    ${Object.entries(par).map(([kw, ads]) => ads.sort((a, b) => a.pos - b.pos).map((a, i) => `<tr>${i ? '<td></td>' : `<td rowspan="1"><b>${escapeHtml(kw)}</b></td>`}
      <td>${escapeHtml(a.conc || a.dom)}</td><td><b>${escapeHtml(a.titre)}</b><br><span class="muted-sm">${escapeHtml(court(a.desc, 140))}</span></td></tr>`).join('')).join('')}
  </tbody></table></div>`;
}

function tablePubs() {
  const D = SEOD.data;
  const rows = concPubs().map(c => {
    const m = D.annonces.filter(a => a.conc === c.nom && a.src === 'meta'), g = D.annonces.filter(a => a.conc === c.nom && a.src === 'google_ads');
    const s = D.annonces.filter(a => a.conc === c.nom && a.src === 'google_recherche');
    const tous = m.concat(g), fmts = {};
    tous.forEach(a => { const f = a.format || 'autre'; fmts[f] = (fmts[f] || 0) + 1; });
    const plusLongue = tous.filter(a => a.jours).sort((a, b) => b.jours - a.jours)[0];
    return { c, m: m.length, g: g.length, s: new Set(s.map(a => a.kw)).size, fmts: Object.entries(fmts).sort((a, b) => b[1] - a[1]).map(([f, n]) => `${f} ${n}`).join(', '), long: plusLongue ? plusLongue.jours : null };
  });
  return `<table class="compact"><thead><tr><th>Concurrent</th><th class="num">Pubs Meta</th><th class="num">Pubs Google</th><th class="num">Mots-clés achetés</th><th>Formats</th><th class="num">Plus longue diffusion</th></tr></thead><tbody>
    ${rows.map(r => `<tr><td><span class="sw-inline" style="background:${D.couleurs[r.c.nom]}"></span>${escapeHtml(r.c.nom)}</td><td class="num">${fr(r.m)}</td><td class="num">${fr(r.g)}</td><td class="num">${fr(r.s)}</td>
      <td>${escapeHtml(r.fmts || '·')}</td><td class="num" ${r.long ? `data-sort="${r.long}"` : ''}>${r.long ? `${fr(r.long)} j` : '·'}</td></tr>`).join('')}
  </tbody></table>`;
}

function cartesPubs() {
  const D = SEOD.data;
  const l = D.annonces.filter(a => a.src !== 'google_recherche' && (SEOD.pubConc === 'tous' || a.conc === SEOD.pubConc))
    .sort((a, b) => (b.jours || 0) - (a.jours || 0)).slice(0, 12);
  if (!l.length) return '<p class="muted">Aucune publicité relevée pour l’instant.</p>';
  return l.map(a => `<article class="ad-card" style="--ac:${D.couleurs[a.conc] || INTEL_AUTRE}">
    <header><b>${escapeHtml(a.conc)}</b><span class="chip-mini">${a.src === 'meta' ? 'Meta' : 'Google'}${a.format ? ` · ${escapeHtml(a.format)}` : ''}</span></header>
    ${a.titre ? `<p class="ad-titre">${escapeHtml(a.titre)}</p>` : ''}
    ${a.texte ? `<p class="ad-texte">${escapeHtml(court(a.texte, 220))}</p>` : '<p class="ad-texte muted">Visuel ou vidéo sans texte relevé</p>'}
    <footer>${a.debut ? `Depuis le ${dayShort(a.debut)}` : ''}${a.jours ? ` · <b class="${a.jours >= 30 ? 'good-txt' : ''}">${fr(a.jours)} j</b>` : ''}${a.plates ? ` · ${escapeHtml(a.plates)}` : ''}${/^https?:/.test(a.lien) ? ` · ${lienExt(a.lien, 'voir')}` : ''}</footer>
  </article>`).join('');
}

function dessinerSeo(j, g) {
  const D = SEOD.data;
  const pv = j ? partDeVoix(j, g) : null;
  graphIntel('seo-pdv', pv && {
    type: 'bar',
    data: { labels: pv.parts.map(p => p.nom), datasets: [{ data: pv.parts.map(p => p.v * 100), backgroundColor: pv.parts.map(p => D.couleurs[p.nom] || '#C9C4B8'), borderRadius: 6, maxBarThickness: 22 }] },
    options: { indexAxis: 'y', maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => `${fr(c.raw, 1)} % des clics estimés` } } },
      scales: { x: { ticks: { callback: v => `${v} %` }, grid: { color: C.grid } }, y: { grid: { display: false } } } },
  }, !!(pv && pv.parts.length), 'Pas encore de relevé Google', 'Il arrive avec le prochain relevé du dimanche');

  const jours = D.joursSerp, noms = [...new Set(D.serp.filter(x => x.conc).map(x => x.conc))];
  graphIntel('seo-evo', {
    type: 'line',
    data: { labels: jours.map(dayShort), datasets: noms.map(n => ({ label: n, data: jours.map(d => { const p = partDeVoix(d, g).parts.find(x => x.nom === n); return p ? p.v * 100 : 0; }),
      borderColor: D.couleurs[n], backgroundColor: D.couleurs[n], tension: .3, pointRadius: 3, borderWidth: 2 })) },
    options: { maintainAspectRatio: false, plugins: { tooltip: { callbacks: { label: c => `${c.dataset.label} : ${fr(c.raw, 1)} %` } } }, scales: { y: { beginAtZero: true, ticks: { callback: v => `${v} %` }, grid: { color: C.grid } }, x: { grid: { display: false } } } },
  }, jours.length >= 2, 'Évolution visible au 2e relevé', 'Un point est ajouté chaque dimanche');
}

/* ---------- Interactions ---------- */
document.addEventListener('click', e => {
  const root = e.target.closest('#seo-root'); if (!root) return;
  if (e.target.closest('[data-intel-code]')) { ouvrirNotes(); return; }
  const g = e.target.closest('[data-seo-g]'); if (g) { SEOD.groupe = g.dataset.seoG; rendreSeo(); return; }
  const s = e.target.closest('[data-seo-store]'); if (s) { SEOD.store = s.dataset.seoStore; rendreSeo(); return; }
  const p = e.target.closest('[data-seo-pc]'); if (p) { SEOD.pubConc = p.dataset.seoPc; rendreSeo(); }
});
document.addEventListener('DOMContentLoaded', () => {
  // même cycle que la veille : chargé au démarrage et à chaque saisie du code équipe
  const charger = window.chargerIntel;
  if (typeof charger === 'function') window.chargerIntel = async function () { const r = charger.apply(this, arguments); chargerSeo(); return r; };
  else chargerSeo();
});
