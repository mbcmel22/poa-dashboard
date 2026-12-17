/* ============================================================
   POA Dashboard · Assistant de questions sur les données
   Sans IA : la question est découpée en intention + compte + réseau + période,
   et la réponse est calculée sur les données déjà chargées par le dashboard
   (STATE pour les chiffres POA, INTEL.data pour concurrents et veille).
   ============================================================ */

const CHAT = { open: false, ctx: { compte: null, net: null, intent: null }, hist: [] };

/* ---------- Vocabulaire ---------- */
const CH_NETS = [
  { key: 'Instagram', poa: 'ig', re: /\b(instagram|insta|ig)\b/ },
  { key: 'TikTok', poa: 'tt', re: /\b(tik ?tok|tt)\b/ },
  { key: 'Facebook', poa: 'fb', re: /\b(facebook|fb)\b/ },
];
const CH_MOIS = ['janvier', 'fevrier', 'mars', 'avril', 'mai', 'juin', 'juillet', 'aout', 'septembre', 'octobre', 'novembre', 'decembre'];
const CH_JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const CH_POA_FIELDS = [
  { field: 'nouveaux', re: /nouveaux abonn|abonnes gagnes|gagne(s|r)? .*abonn/, label: 'nouveaux abonnés', sing: 'nouvel abonné' },
  { field: 'abonnes', re: /abonn|followers|communaute/, label: 'abonnés', sing: 'abonné' },
  { field: 'visites_profil', re: /visite/, label: 'visites du profil', sing: 'visite du profil' },
  { field: 'clics_lien', re: /clic/, label: 'clics sur un lien', sing: 'clic sur un lien' },
  { field: 'interactions', re: /interaction|likes?|j.?aime|commentaire|partage/, label: 'interactions', sing: 'interaction' },
  { field: 'publications', re: /publication|posts?\b|videos? publiee/, label: 'publications' },
  { field: 'vues', re: /\bvues?\b|impressions?|portee|vu\b/, label: 'vues', sing: 'vue' },
];

/* Intentions, testées dans l'ordre : la première qui correspond l'emporte */
const CH_INTENTS = [
  ['aide', /^(aide|help|\?|bonjour|salut|hello)\b|que (peux|sais)|quelles? questions?|exemples?|comment (ca|tu) marche/],
  ['fraicheur', /a jour|mise a jour|fraicheur|date des donnees|derniere? (releve|donnee)|quand .*(releve|actualise)/],
  ['pubs', /\bpubs?\b|publicit|annonce|\bads?\b|sponsoris|\bsea\b|ad library|campagnes? (payante|google|meta|facebook)/],
  ['aso', /app ?store|play ?store|google play|\bstores?\b|\baso\b|note (de|sur) l.?app|nombre d.?avis|\bavis\b|etoiles?/],
  ['seo', /\bseo\b|google|referencement|position(ne|nement)?|premier sur|top ?(3|10)|serp|mots?.?cles?|requetes?|part de voix|classe sur/],
  ['reco', /recommand|\bbrief\b|conseil|que (dois|devrais|faut)|quoi faire|priorit/],
  ['alertes', /alerte|bad ?buzz|virage|polemique|crise|scandale/],
  ['fiche', /fiche|\bton\b|ligne (edito|directrice)|positionnement|\bcible\b|strategie|menace|force|faiblesse|pilier|qui (est|sont)|c.?est quoi|parle.?moi|presente|portrait|a retenir/],
  ['compare', /compar|classement|class(e|er)|\bvs\b|versus|face a|par rapport|benchmark|qui (publie|poste|a|fait|gagne) le plus|le plus (actif|suivi|engage)|tous les concurrents|les concurrents/],
  ['rythme', /rythme|frequen|cadence|combien de (publication|post|video|reel|carrousel)|publie|poste|posts? par|publications? par|jours? de publication|quel(s)? jours?|a quelle heure|quelle heure|creneau|regularite/],
  ['top', /meilleur|\btop\b|plus performant|qui marche|cartonn|plus vue?s?|viral|surperform|fonctionne le mieux|marche le mieux/],
  ['formats', /format|\breels?\b|carrousel|\bimages?\b/],
  ['engagement', /engagement|taux d.?interaction|engage/],
  ['abonnes', /abonn|followers|communaute|croissance|grandi/],
  ['audience', /audience|\bage\b|tranche|genre|femmes?|hommes?|\bpays\b|ville|sexe|qui (nous )?(suit|regarde)|source de trafic|recherches?/],
  ['veille', /veille|mention|parle de|article|presse|actu|news|on dit|medias?|google news/],
  ['poa', /\bvues?\b|interaction|visite|clic|publication|impressions?|portee|nouveaux/],
];

const CH_SUGGESTIONS_BASE = [
  'Rythme de publication de Jow',
  'Qui publie le plus sur Instagram ?',
  'Nos vues Instagram ce mois-ci',
  'Meilleures publications de Foodvisor',
  'Abonnés de Yazio sur TikTok',
  'Âge de notre audience TikTok',
  'Fiche de MyFitnessPal',
  'Les données sont à jour jusqu’à quand ?',
];

/* ============================================================
   OUTILS
   ============================================================ */
const chN = s => norm(String(s || '')).replace(/[’']/g, ' ').replace(/[^a-z0-9@._ ?-]+/g, ' ').replace(/\s+/g, ' ').trim();
const chE = s => escapeHtml(s);
const chJour = d => (d ? dayLabel(d) : '·');
const chJourCourt = d => (d ? dayShort(d) : '·');
const chMax = arr => arr.filter(Boolean).sort().pop() || null;
const chDiff = (a, b) => joursEntre(a, b);

function levenshtein(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 3;
  const m = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) m[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    m[i][j] = Math.min(m[i - 1][j] + 1, m[i][j - 1] + 1, m[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return m[a.length][b.length];
}

const intelDispo = () => !!(typeof INTEL !== 'undefined' && INTEL.data);

/* Comptes connus : POA + concurrents de la configuration (noms et identifiants) */
function chComptes() {
  const out = [{ nom: 'POA', type: 'nous', instagram: 'poa.food', tiktok: 'poa.food', alias: ['poa', 'poa.food', 'poafood', 'nous', 'notre', 'nos', 'mon compte', 'notre compte', 'chez nous'] }];
  if (!intelDispo()) return out;
  INTEL.data.comptes.forEach(c => {
    if (c.type === 'nous') { Object.assign(out[0], { nom: c.nom, instagram: c.instagram || out[0].instagram, tiktok: c.tiktok || out[0].tiktok }); return; }
    const alias = new Set([chN(c.nom), chN(c.nom).replace(/\s+/g, '')]);
    [c.instagram, c.tiktok].filter(Boolean).forEach(h => {
      const x = chN(h); alias.add(x); alias.add(x.replace(/[._](fr|app|france|officiel|official|food)$/, '')); alias.add(x.replace(/[._]/g, ''));
    });
    out.push({ ...c, alias: [...alias].filter(a => a.length >= 2) });
  });
  return out;
}
function chComptesSeo(base) {
  if (typeof SEOD === 'undefined' || !SEOD.data) return base;
  SEOD.data.conc.forEach(c => {
    if (base.some(b => chN(b.nom) === chN(c.nom))) return;
    const alias = new Set([chN(c.nom), chN(c.nom).replace(/\s+/g, '')]);
    if (c.domaine) { alias.add(chN(c.domaine)); alias.add(chN(c.domaine).split('.')[0]); }
    base.push({ nom: c.nom, type: c.type === 'nous' ? 'nous' : 'concurrent', seoSeul: true, alias: [...alias].filter(a => a.length >= 2) });
  });
  return base;
}

function chTrouverCompte(t) {
  const comptes = chComptesSeo(chComptes()), mots = t.split(' ');
  let best = null;
  comptes.forEach(c => c.alias.forEach(a => {
    const re = new RegExp(`(^|[^a-z0-9])@?${a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`);
    if (re.test(t) && (!best || a.length > best.len)) best = { c, len: a.length };
  }));
  if (best) return best.c;
  // fautes de frappe : un mot à une lettre près d'un nom de 4 lettres ou plus
  for (const c of comptes) {
    if (c.type === 'nous') continue;
    for (const a of c.alias) if (a.length >= 4 && !a.includes(' ') && mots.some(m => m.length >= 4 && levenshtein(m, a) <= 1)) return c;
  }
  return null;
}

/* Période demandée dans la question, ou null */
function chPeriode(t) {
  const auj = aujourdhui();
  let m;
  if (/aujourd ?hui/.test(t)) return { from: auj, to: auj, label: 'aujourd’hui' };
  if (/\bhier\b/.test(t)) { const h = addDays(auj, -1); return { from: h, to: h, label: 'hier' }; }
  if (/semaine (derniere|passee|precedente)/.test(t)) { const l = addDays(mondayOf(auj), -7); return { from: l, to: addDays(l, 6), label: 'la semaine dernière' }; }
  if (/cette semaine/.test(t)) return { from: mondayOf(auj), to: auj, label: 'cette semaine' };
  if (/mois (dernier|passe|precedent)/.test(t)) { const d = new Date(); const p = new Date(d.getFullYear(), d.getMonth() - 1, 1); const k = ymd(p).slice(0, 7); return { from: k + '-01', to: lastDayOfMonth(k), label: `en ${MOIS_LONG[p.getMonth()]}` }; }
  if (/ce mois|mois.?ci|mois en cours/.test(t)) return { from: auj.slice(0, 7) + '-01', to: auj, label: 'ce mois-ci' };
  if (/cette annee|depuis janvier/.test(t)) return { from: auj.slice(0, 4) + '-01-01', to: auj, label: 'cette année' };
  if ((m = /(\d+) (derniers? )?(jours?|j)\b/.exec(t))) { const n = +m[1]; return { from: addDays(auj, -(n - 1)), to: auj, label: `sur les ${n} derniers jours`, glissant: n }; }
  if ((m = /(\d+) (dernieres? )?semaines?/.exec(t))) { const n = +m[1] * 7; return { from: addDays(auj, -(n - 1)), to: auj, label: `sur les ${m[1]} dernières semaines`, glissant: n }; }
  if ((m = /(\d+) (derniers? )?mois/.exec(t))) { const n = Math.round(+m[1] * 30.4); return { from: addDays(auj, -(n - 1)), to: auj, label: `sur les ${m[1]} derniers mois`, glissant: n }; }
  if (/(derniere|cette) semaine|7 jours|une semaine/.test(t)) return { from: addDays(auj, -6), to: auj, label: 'sur les 7 derniers jours', glissant: 7 };
  if (/depuis (le debut|toujours|le lancement)|\btout\b|historique/.test(t)) return { from: '2000-01-01', to: auj, label: 'depuis le début' };
  for (let i = 0; i < 12; i++) {
    const re = new RegExp(`\\b${CH_MOIS[i]}( (20\\d\\d))?\\b`);
    if ((m = re.exec(t))) {
      let an = m[2] ? +m[2] : +auj.slice(0, 4);
      if (!m[2] && `${an}-${String(i + 1).padStart(2, '0')}` > auj.slice(0, 7)) an--;
      const k = `${an}-${String(i + 1).padStart(2, '0')}`;
      return { from: k + '-01', to: lastDayOfMonth(k), label: `en ${MOIS_LONG[i]} ${an}` };
    }
  }
  return null;
}

/* Glisse une période « relative à aujourd'hui » sur la date du dernier relevé quand les données s'arrêtent avant */
function chCaler(p, fin, defautJours) {
  if (!p) return { from: addDays(fin, -(defautJours - 1)), to: fin, label: `sur les ${defautJours} jours avant le ${chJourCourt(fin)}`, cale: true };
  if (p.glissant && fin < p.to) return { from: addDays(fin, -(p.glissant - 1)), to: fin, label: `sur les ${p.glissant} jours avant le ${chJourCourt(fin)}`, cale: true };
  return p;
}

/* ============================================================
   DONNÉES CONCURRENTS (INTEL)
   ============================================================ */
const chHandle = (c, net) => (net === 'TikTok' ? c.tiktok : c.instagram);
function chFinReleve(c, net) {
  const D = INTEL.data, h = chHandle(c, net);
  return chMax([...D.releves.filter(x => x.r === net && x.c === h).map(x => x.d), ...D.posts.filter(p => p.r === net && p.c === h).map(p => p.d)]);
}
function chPosts(c, net, r) {
  const h = chHandle(c, net);
  return INTEL.data.posts.filter(p => p.r === net && p.c === h && (!r || dansR(p.d, r)));
}
const chNetsCompte = c => ['Instagram', 'TikTok'].filter(n => chHandle(c, n));
function chAvertRetard(fin, quoi = 'les publications plus récentes ne sont pas encore comptées') {
  const j = chDiff(fin, aujourdhui());
  return j > 7 ? `Dernier relevé le ${chJour(fin)} (il y a ${j} jours) : ${quoi}.` : '';
}
function chParSemaine(n, r, debutDonnees) {
  const debut = debutDonnees && debutDonnees > r.from ? debutDonnees : r.from;
  const jours = Math.max(7, chDiff(debut, r.to) + 1);
  return n / (jours / 7);
}

/* ============================================================
   RÉPONSES
   ============================================================ */
const R = (html, opts = {}) => ({ html, ...opts });
const liste = items => `<ul class="ch-list">${items.map(x => `<li>${x}</li>`).join('')}</ul>`;
const tableau = (heads, rows) => `<table class="ch-table"><thead><tr>${heads.map((h, i) => `<th${i ? ' class="num"' : ''}>${h}</th>`).join('')}</tr></thead>
  <tbody>${rows.map(r => `<tr>${r.map((v, i) => `<td${i ? ' class="num"' : ''}>${v}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
const source = t => `<p class="ch-src">${t}</p>`;

function repAide() {
  return R(`<p>Je réponds en calculant directement sur les chiffres du dashboard, sans IA. Pose une question avec un <b>compte</b> (POA, Jow, Yazio…), un <b>réseau</b> et une <b>période</b> si tu veux.</p>
    ${liste([
      '<b>Concurrents</b> : rythme de publication, jours et heures, abonnés, engagement, formats, meilleures publications, fiche, alertes',
      '<b>Comparaisons</b> : « qui publie le plus sur TikTok ? », « classement engagement Instagram »',
      '<b>POA</b> : vues, interactions, visites, abonnés, publications, meilleures publications, audience',
      '<b>Veille</b> : « mentions de POA ce mois-ci », « que dit la presse de Foodvisor ? »',
      '<b>SEO & SEA</b> : « qui est premier sur « lasagnes healthy » ? », « pubs de Yazio », « note de Jow sur l’App Store »',
      '<b>Périodes</b> : cette semaine, ce mois-ci, mois dernier, en novembre, 30 derniers jours…',
    ])}`, { suggestions: CH_SUGGESTIONS_BASE.slice(0, 4) });
}

function repSansIntel() {
  if (typeof INTEL !== 'undefined' && INTEL.loading) return R('<p>Les données concurrents sont en cours de chargement. Repose ta question dans quelques secondes.</p>');
  return R(`<p>Les données concurrents et la veille ne s’affichent qu’avec le <b>code équipe</b>. Ouvre <b>Notes</b> en haut de l’écran et saisis-le une fois sur cet appareil.</p>
    <p class="ch-muted">Sans code, je peux quand même répondre sur les chiffres de POA (vues, abonnés, publications, audience).</p>`, { suggestions: ['Nos vues Instagram ce mois-ci', 'Âge de notre audience TikTok'] });
}

/* ---------- Rythme de publication ---------- */
function rythmeConcurrent(c, nets, p) {
  const blocs = [], sugg = [], fins = [];
  nets.forEach(net => {
    const fin = chFinReleve(c, net);
    if (!fin) { blocs.push(`<p><b>${net}</b> : aucune publication relevée pour ce compte.</p>`); return; }
    const r = chCaler(p, fin, 90);
    const tous = chPosts(c, net), ps = tous.filter(x => dansR(x.d, r));
    const debutDonnees = tous.map(x => x.d).sort()[0];
    const parSem = chParSemaine(ps.length, r, debutDonnees);
    const h = ((INTEL.data.habitudes || {})[c.nom] || {})[net];
    const jours = {}; ps.forEach(x => { const j = CH_JOURS[weekdayOf(x.d)]; jours[j] = (jours[j] || 0) + 1; });
    const topJours = Object.entries(jours).sort((a, b) => b[1] - a[1]).slice(0, 2);
    const formats = {}; ps.forEach(x => { formats[x.format] = (formats[x.format] || 0) + 1; });
    const fmtTxt = Object.entries(formats).sort((a, b) => b[1] - a[1]).map(([f, n]) => `${f} ${Math.round(n / ps.length * 100)} %`).join(', ');
    const derniere = tous.map(x => x.d).sort().pop();
    const lignes = [
      `<b>${fr(parSem, 1)} publication${parSem >= 2 ? 's' : ''} par semaine</b> ${r.label} (${plur(ps.length, 'publication')})`,
      topJours.length ? `Jours les plus fréquents : ${topJours.map(([j, n]) => `${j} (${n})`).join(', ')}` : null,
      h && h.creneaux && h.creneaux.length ? `Créneau habituel : ${h.creneaux[0].valeur}${h.heure_mediane ? `, vers ${h.heure_mediane.replace(':', ' h ')}` : ''}` : null,
      fmtTxt ? `Formats : ${fmtTxt}` : null,
      derniere ? `Dernière publication relevée : ${chJour(derniere)}` : null,
      h && h.changements && h.changements.length ? `Ce qui bouge : ${h.changements.map(chE).join(' · ')}` : null,
    ].filter(Boolean);
    fins.push(fin);
    blocs.push(`<p class="ch-net"><b>${net}</b>${chHandle(c, net) ? ` <span class="ch-muted">@${chE(chHandle(c, net))}</span>` : ''}</p>${liste(lignes)}`);
  });
  const retard = fins.length ? chAvertRetard(fins.sort()[fins.length - 1]) : '';
  if (retard) blocs.push(`<p class="ch-warn">${retard}</p>`);
  sugg.push(`Meilleures publications de ${c.nom}`, `Abonnés de ${c.nom}`, 'Qui publie le plus sur Instagram ?');
  return R(`<p>Rythme de publication de <b>${chE(c.nom)}</b> :</p>${blocs.join('')}${source('Calculé sur les publications relevées par la veille (Apify). Le rythme ne compte que la période couverte par les relevés.')}`,
    { page: 'concurrents', suggestions: sugg });
}

function rythmePoa(nets, p) {
  const r = p || { from: addDays(aujourdhui(), -27), to: aujourdhui(), label: 'sur les 28 derniers jours' };
  const lignes = nets.map(nk => {
    const n = NET_BY_KEY[nk];
    const posts = STATE.contenus.filter(c => c.net === nk && c.pub && dansR(ymd(c.pub), r));
    const daily = STATE.daily[`${nk}_publications`] || {};
    const parJour = Object.entries(daily).filter(([d]) => dansR(d, r));
    const total = parJour.length ? sum(parJour.map(x => x[1])) : posts.length;
    if (!parJour.length && !posts.length) return `<b>${n.label}</b> : pas de donnée de publication sur la période`;
    const fin = parJour.length ? chMax(parJour.map(x => x[0])) : r.to;
    const jours = Math.max(7, chDiff(r.from, fin < r.to ? fin : r.to) + 1);
    const derniere = STATE.contenus.filter(c => c.net === nk && c.pub).map(c => ymd(c.pub)).sort().pop();
    return `<b>${n.label}</b> : ${plur(total, 'publication')}, soit <b>${fr(total / (jours / 7), 1)} par semaine</b>${derniere ? ` · dernière le ${chJourCourt(derniere)}` : ''}`;
  });
  return R(`<p>Rythme de publication de <b>POA</b> ${r.label} :</p>${liste(lignes)}
    ${source('Instagram et Facebook : comptage de l’API Meta (stories comprises sur Instagram). TikTok : publications de l’onglet Contenus.')}`, { page: 'reseaux', suggestions: ['Rythme de publication de Jow', 'Nos meilleures publications ce mois-ci'] });
}

/* ---------- Abonnés ---------- */
function abonnesConcurrent(c, nets, p) {
  const blocs = nets.map(net => {
    const h = chHandle(c, net), rel = INTEL.data.releves.filter(x => x.r === net && x.c === h).sort((a, b) => (a.d < b.d ? -1 : 1));
    if (!rel.length) return `<b>${net}</b> : pas de relevé d’abonnés`;
    const fin = rel[rel.length - 1].d, r = chCaler(p, fin, 28);
    const avant = d => { let o = null; rel.forEach(x => { if (x.d <= d) o = x; }); return o; };
    const a = avant(r.from) || rel.find(x => dansR(x.d, r)), b = avant(r.to);
    if (!b) return `<b>${net}</b> : premier relevé le ${chJourCourt(rel[0].d)}, après la période demandée`;
    const gain = a && b && a !== b ? b.ab - a.ab : null;
    return `<b>${net}</b> : <b>${fr(b.ab)}</b> abonnés au ${chJourCourt(b.d)}${gain !== null ? ` · ${signe(gain)}${fr(gain)} ${r.label} (${signe(gain)}${fr(a.ab ? gain / a.ab * 100 : 0, 1)} %)` : ''}`;
  });
  const fins = nets.map(n => chFinReleve(c, n)).filter(Boolean).sort();
  return R(`<p>Abonnés de <b>${chE(c.nom)}</b> :</p>${liste(blocs)}${fins.length && chAvertRetard(fins[fins.length - 1]) ? `<p class="ch-warn">${chAvertRetard(fins[fins.length - 1], 'les abonnés gagnés depuis ne sont pas encore comptés')}</p>` : ''}`,
    { page: 'concurrents', suggestions: [`Rythme de publication de ${c.nom}`, 'Classement des abonnés sur Instagram'] });
}

/* ---------- Engagement ---------- */
function engagementConcurrent(c, nets, p) {
  const blocs = nets.map(net => {
    const fin = chFinReleve(c, net); if (!fin) return `<b>${net}</b> : pas de publication relevée`;
    const r = chCaler(p, fin, 90), ps = chPosts(c, net, r), e = mediane(ps.map(x => engPost(net, x)));
    return `<b>${net}</b> : engagement médian <b>${pct(e, 2)}</b> sur ${plur(ps.length, 'publication')} ${r.label}`;
  });
  return R(`<p>Engagement de <b>${chE(c.nom)}</b> :</p>${liste(blocs)}${source('Instagram : interactions ÷ abonnés. TikTok : interactions ÷ vues. Médiane des publications, pour ne pas être faussé par une seule vidéo virale.')}`,
    { page: 'concurrents', suggestions: [`Meilleures publications de ${c.nom}`, 'Classement engagement TikTok'] });
}

function engagementPoa(nets, p) {
  const r = p || chPeriodeDashboard();
  const lignes = nets.map(nk => {
    const v = chSomme(`${nk}_vues`, r), i = chSomme(`${nk}_interactions`, r);
    if (v.total === null || i.total === null) return `<b>${NET_BY_KEY[nk].label}</b> : pas assez de données`;
    return `<b>${NET_BY_KEY[nk].label}</b> : <b>${v.total >= MIN_VUES_ENGAGEMENT ? pct(i.total / v.total, 1) : '·'}</b> (${fr(i.total)} interactions pour ${fr(v.total)} vues)${v.total < MIN_VUES_ENGAGEMENT ? ' · trop peu de vues pour un taux fiable' : ''}`;
  });
  return R(`<p>Engagement de <b>POA</b> ${r.label} :</p>${liste(lignes)}${source('Interactions ÷ vues, comme sur la page Réseaux sociaux.')}`, { page: 'reseaux' });
}

/* ---------- Meilleures publications ---------- */
function topConcurrent(c, nets, p) {
  const blocs = nets.map(net => {
    const fin = chFinReleve(c, net); if (!fin) return '';
    const r = chCaler(p, fin, 90), tous = chPosts(c, net), med = mediane(tous.map(x => x.inter));
    const top = chPosts(c, net, r).filter(x => x.inter !== null).sort((a, b) => b.inter - a.inter).slice(0, 3);
    if (!top.length) return `<p class="ch-net"><b>${net}</b> : aucune publication ${r.label}</p>`;
    return `<p class="ch-net"><b>${net}</b> <span class="ch-muted">${r.label}</span></p>${liste(top.map(x => `${lienExt(x.lien, `« ${chE(court(x.texte, 80) || '(sans texte)')} »`)}<br><span class="ch-muted">${chJourCourt(x.d)} · ${chE(x.format)} · ${fr(x.inter)} interactions${x.vues ? ` · ${fr(x.vues)} vues` : ''}${med ? ` · ${fr(x.inter / med, 1)} fois son niveau habituel` : ''}</span>`))}`;
  }).filter(Boolean);
  return R(`<p>Meilleures publications de <b>${chE(c.nom)}</b> (par interactions) :</p>${blocs.join('') || '<p>Aucune publication relevée.</p>'}`, { page: 'concurrents', suggestions: [`Formats de ${c.nom}`, `Rythme de publication de ${c.nom}`] });
}

function topPoa(nets, p) {
  const r = p || chPeriodeDashboard();
  const inter = c => sum([c.likes, c.comm, c.part, c.enr]);
  const eng = c => (c.vues ? inter(c) / c.vues : null);
  const posts = STATE.contenus.filter(c => nets.includes(c.net) && c.pub && dansR(ymd(c.pub), r) && c.vues >= MIN_VUES_ENGAGEMENT && eng(c) !== null)
    .sort((a, b) => eng(b) - eng(a)).slice(0, 5);
  if (!posts.length) return R(`<p>Aucune publication de POA ${r.label} avec au moins ${MIN_VUES_ENGAGEMENT} vues.</p>`, { suggestions: ['Nos meilleures publications depuis le début'] });
  return R(`<p>Meilleures publications de <b>POA</b> ${r.label} (taux d’engagement, au moins ${MIN_VUES_ENGAGEMENT} vues) :</p>
    ${liste(posts.map(c => `${lienExt(c.lien, `« ${chE(court(c.titre, 80) || '(sans titre)')} »`)}<br><span class="ch-muted">${NET_BY_KEY[c.net].label} · ${chJourCourt(ymd(c.pub))} · <b>${pct(eng(c), 1)}</b> · ${fr(c.vues)} vues</span>`))}`, { page: 'reseaux' });
}

/* ---------- Formats ---------- */
function formatsConcurrent(c, nets, p) {
  const blocs = nets.map(net => {
    const fin = chFinReleve(c, net); if (!fin) return '';
    const r = chCaler(p, fin, 90), ps = chPosts(c, net, r);
    if (!ps.length) return `<p class="ch-net"><b>${net}</b> : aucune publication ${r.label}</p>`;
    const g = {}; ps.forEach(x => { (g[x.format] ||= []).push(x); });
    const rows = Object.entries(g).sort((a, b) => b[1].length - a[1].length).map(([f, l]) => [chE(f), `${Math.round(l.length / ps.length * 100)} %`, pct(mediane(l.map(x => engPost(net, x))), 2)]);
    return `<p class="ch-net"><b>${net}</b> <span class="ch-muted">${r.label}, ${plur(ps.length, 'publication')}</span></p>${tableau(['Format', 'Part', 'Engagement médian'], rows)}`;
  }).filter(Boolean);
  return R(`<p>Formats de <b>${chE(c.nom)}</b> :</p>${blocs.join('') || '<p>Aucune publication relevée.</p>'}`, { page: 'concurrents' });
}

/* ---------- Comparaison entre comptes ---------- */
function chMetriqueCompare(t) {
  if (/abonn|followers|suivi|communaute|croissance/.test(t)) return 'ab';
  if (/engag/.test(t)) return 'eng';
  if (/\bvues?\b/.test(t)) return 'vues';
  return 'freq';
}
function repCompare(t, nets, p) {
  if (!intelDispo()) return repSansIntel();
  const net = nets[0] || 'Instagram', met = chMetriqueCompare(t);
  const fin = chMax(INTEL.data.releves.filter(x => x.r === net).map(x => x.d)) || aujourdhui();
  const r = chCaler(p, fin, met === 'ab' ? 28 : 90);
  const b = benchmark(net, r).filter(x => (met === 'ab' ? x.ab !== null : met === 'freq' ? x.freq !== null : x[met] !== null));
  const cle = { freq: x => x.freq, ab: x => x.ab, eng: x => x.eng, vues: x => x.vues }[met];
  b.sort((x, y) => (cle(y) ?? -1) - (cle(x) ?? -1));
  const titres = { freq: 'Publications / sem.', ab: 'Abonnés', eng: 'Engagement médian', vues: 'Vues médianes' };
  const rows = b.map((x, i) => [`${i + 1}. ${x.type === 'nous' ? '<b>' : ''}${chE(x.nom)}${x.type === 'nous' ? '</b>' : ''}`,
    met === 'freq' ? fr(x.freq, 1) : met === 'ab' ? `${fr(x.ab)}${x.gain !== null ? ` <span class="ch-muted">(${signe(x.gain)}${fr(x.gain)})</span>` : ''}` : met === 'eng' ? pct(x.eng, 2) : (x.vues === null ? '·' : fr(x.vues))]);
  if (!rows.length) return R(`<p>Pas assez de données ${net} ${r.label} pour comparer.</p>`);
  const retard = chAvertRetard(fin, met === 'ab' ? 'les abonnés gagnés depuis ne sont pas encore comptés' : undefined);
  return R(`<p>Classement <b>${net}</b>, ${titres[met].toLowerCase()} (${r.label}) :</p>${tableau(['Compte', titres[met]], rows)}
    ${retard ? `<p class="ch-warn">${retard}</p>` : ''}
    ${source(met === 'eng' ? (net === 'TikTok' ? 'Engagement = interactions ÷ vues, médiane des publications.' : 'Engagement = interactions ÷ abonnés, médiane des publications.') : 'Même méthode pour POA et les concurrents (relevé Apify).')}`,
  { page: 'concurrents', suggestions: [`Classement ${met === 'freq' ? 'engagement' : 'rythme de publication'} ${net}`, `Qui publie le plus sur ${net === 'Instagram' ? 'TikTok' : 'Instagram'} ?`] });
}

/* ---------- Fiche, alertes, veille ---------- */
function repFiche(c) {
  const F = (INTEL.data.fiches || {})[c.nom], f = F && F.fiche;
  if (!f) return R(`<p>Pas encore de fiche pour <b>${chE(c.nom)}</b>. L’agent veille la rédige lors de son passage du matin.</p>`, { page: 'concurrents', suggestions: [`Rythme de publication de ${c.nom}`] });
  const m = MENACES[f.niveau_menace];
  return R(`<p><b>${chE(c.nom)}</b>${m ? ` · ${m[0].toLowerCase()}` : ''}${f.tendance ? ` · ${TENDANCES[f.tendance].toLowerCase()}` : ''}</p>
    ${f.positionnement ? `<p>${chE(f.positionnement)}</p>` : ''}
    ${liste([f.ton ? `<b>Ton</b> : ${chE(f.ton)}` : null, f.ligne_editoriale ? `<b>Ligne éditoriale</b> : ${chE(f.ligne_editoriale)}` : null, f.cible ? `<b>Cible</b> : ${chE(f.cible)}` : null].filter(Boolean))}
    ${f.a_retenir_pour_poa && f.a_retenir_pour_poa.length ? `<p><b>À retenir pour POA</b></p>${liste(f.a_retenir_pour_poa.map(chE))}` : ''}
    ${source(`Fiche mise à jour le ${chJour(F.maj)} par l’agent veille.`)}`, { page: 'concurrents', suggestions: [`Rythme de publication de ${c.nom}`, `Alertes ${c.nom}`] });
}

function repAlertes(c, p) {
  const r = p || { from: addDays(aujourdhui(), -29), to: aujourdhui(), label: 'sur les 30 derniers jours' };
  const l = INTEL.data.alertes.filter(a => dansR(a.date, r) && (!c || c.type === 'nous' || a.nom === c.nom));
  if (!l.length) return R(`<p>Aucune alerte${c && c.type !== 'nous' ? ` sur <b>${chE(c.nom)}</b>` : ''} ${r.label}.</p>`, { page: 'concurrents' });
  return R(`<p>${plur(l.length, 'alerte')}${c && c.type !== 'nous' ? ` sur <b>${chE(c.nom)}</b>` : ''} ${r.label} :</p>
    ${liste(l.slice(0, 6).map(a => `<b>${chJourCourt(a.date)} · ${chE(a.nom)}</b> (${chE(TYPES_ALERTE[a.type] || a.type)}, ${chE(a.niveau)}) : ${chE(a.titre)}${a.implication_poa ? `<br><span class="ch-muted">Pour POA : ${chE(a.implication_poa)}</span>` : ''}`))}`, { page: 'concurrents' });
}

function repVeille(c, p) {
  const r = p || { from: addDays(aujourdhui(), -29), to: aujourdhui(), label: 'sur les 30 derniers jours' };
  const noms = c && c.type !== 'nous' ? c.alias.filter(a => a.length >= 3) : null;
  const l = INTEL.data.veille.filter(v => dansR(v.d, r) && (noms ? noms.some(a => chN(`${v.sujet} ${v.titre} ${v.extrait}`).includes(a)) : v.type === 'marque'));
  const qui = noms ? `<b>${chE(c.nom)}</b>` : '<b>POA</b>';
  if (!l.length) return R(`<p>Aucune mention de ${qui} relevée ${r.label}.</p>${source('Veille Google News et TikTok, chaque matin.')}`, { page: 'veille' });
  const tons = {}; l.forEach(v => { if (v.ton) tons[v.ton] = (tons[v.ton] || 0) + 1; });
  return R(`<p>${plur(l.length, 'mention')} de ${qui} ${r.label}${Object.keys(tons).length ? ` (${Object.entries(tons).map(([t, n]) => `${n} ${t}`).join(', ')})` : ''} :</p>
    ${liste(l.slice(0, 5).map(v => `${lienExt(v.lien, chE(court(v.titre, 90)))}<br><span class="ch-muted">${chJourCourt(v.d)}${v.media ? ` · ${chE(v.media)}` : ''}</span>`))}`, { page: 'veille' });
}

/* ---------- Brief, fraîcheur ---------- */
function repReco() {
  const b = INTEL.data.briefs.find(x => x.type === 'quotidien');
  if (!b) return R('<p>Pas encore de brief publié par l’agent stratégique.</p>', { page: 'reco' });
  const k = b.contenu, recos = (k.recommandations || []).slice().sort((x, y) => (IMPACT[y.impact] || 0) - (IMPACT[x.impact] || 0)).slice(0, 3);
  return R(`<p>Brief du <b>${chJour(b.date)}</b>${k.resume ? ` : ${chE(k.resume)}` : ''}</p>
    ${recos.length ? `<p><b>Priorités</b></p>${liste(recos.map(x => `${chE(x.titre)} <span class="ch-muted">(impact ${chE(x.impact)}, effort ${chE(x.effort)})</span>`))}` : ''}`, { page: 'reco' });
}

function repFraicheur() {
  const lignes = NETS.map(n => {
    const d = chMax(Object.keys(STATE.daily[`${n.key}_vues`] || {}));
    return `<b>${n.label}</b> (chiffres POA) : jusqu’au ${chJour(d)}`;
  });
  const rel = chMax(STATE.contenus.map(c => c.releve && ymd(c.releve)));
  if (rel) lignes.push(`<b>Publications POA</b> : relevées le ${chJour(rel)}`);
  const aud = chMax((STATE.audience || []).map(a => ymd(a.d)));
  if (aud) lignes.push(`<b>Audience</b> : relevé du ${chJour(aud)}`);
  if (intelDispo()) {
    const c = chMax(INTEL.data.releves.filter(x => x.c !== 'poa.food').map(x => x.d));
    lignes.push(`<b>Concurrents</b> : dernier relevé le ${chJour(c)}${c && chDiff(c, aujourdhui()) > 7 ? ' <span class="ch-warn-inline">en retard</span>' : ''}`);
    lignes.push(`<b>Veille</b> : dernier article le ${chJour(chMax(INTEL.data.veille.map(v => v.d)))}`);
  }
  return R(`<p>Fraîcheur des données :</p>${liste(lignes)}${source('TikTok arrive par l’export hebdomadaire du lundi, d’où quelques jours de décalage.')}`, { page: 'sources' });
}

/* ---------- Chiffres POA ---------- */
function chPeriodeDashboard() {
  const r = currentRange();
  return r ? { ...r, label: `sur la période affichée (${periodLabel()})` } : { from: addDays(aujourdhui(), -27), to: aujourdhui(), label: 'sur les 28 derniers jours' };
}
function chSomme(code, r) {
  const d = STATE.daily[code];
  if (d && Object.keys(d).length) {
    const l = Object.entries(d).filter(([k]) => dansR(k, r));
    if (!l.length) return { total: null, fin: chMax(Object.keys(d)) };
    const m = BY_CODE[code];
    const total = m && m.kind === 'stock' ? l.sort((a, b) => (a[0] < b[0] ? -1 : 1))[l.length - 1][1] : sum(l.map(x => x[1]));
    return { total, fin: chMax(l.map(x => x[0])), jours: l.length };
  }
  // saisie mensuelle seulement
  const mois = STATE.months.filter(k => k + '-01' <= r.to && lastDayOfMonth(k) >= r.from);
  const v = mois.map(k => valM(code, k)).filter(x => x !== null);
  return { total: v.length ? (BY_CODE[code] && BY_CODE[code].kind === 'stock' ? v[v.length - 1] : sum(v)) : null, fin: null, mensuel: true };
}
function repPoa(t, nets, p) {
  const f = CH_POA_FIELDS.find(x => x.re.test(t)) || CH_POA_FIELDS.find(x => x.field === 'vues');
  if (f.field === 'publications') return rythmePoa(nets, p);
  const r = p || chPeriodeDashboard();
  const n = chDiff(r.from, r.to) + 1, prev = { from: addDays(r.from, -n), to: addDays(r.from, -1) };
  const lignes = nets.map(nk => {
    const code = `${nk}_${f.field}`;
    if (!BY_CODE[code]) return null;
    const cur = chSomme(code, r), pr = chSomme(code, prev);
    if (cur.total === null) return `<b>${NET_BY_KEY[nk].label}</b> : pas de donnée${cur.fin ? ` (chiffres jusqu’au ${chJourCourt(cur.fin)})` : ''}`;
    const evo = f.field !== 'abonnes' && pr.total ? (cur.total - pr.total) / pr.total : null;
    const retard = cur.fin && cur.fin < r.to && r.to <= aujourdhui() ? ` <span class="ch-muted">(données jusqu’au ${chJourCourt(cur.fin)})</span>` : '';
    return `<b>${NET_BY_KEY[nk].label}</b> : <b>${fr(cur.total)}</b> ${cur.total > 1 ? f.label : f.sing}${evo !== null && pr.total >= 30 ? ` · ${signe(evo)}${fr(evo * 100, 0)} % vs les ${n} jours précédents` : ''}${retard}`;
  }).filter(Boolean);
  return R(`<p>${cap(f.label)} de <b>POA</b> ${r.label} :</p>${liste(lignes)}${f.field === 'abonnes' ? source('Total relevé le dernier jour de la période.') : ''}`,
    { page: 'reseaux', suggestions: [`Nos ${f.label} le mois dernier`, 'Nos meilleures publications ce mois-ci'] });
}

/* ---------- Audience ---------- */
const CH_DIMS = [
  { re: /\bage|tranche/, dim: 'age', label: 'Âge' }, { re: /genre|femme|homme|sexe/, dim: 'genre', label: 'Genre' },
  { re: /pays|ville/, dim: 'pays', label: 'Pays' }, { re: /source|trafic|pour toi/, dim: 'source de trafic', label: 'Sources de trafic' },
  { re: /recherche/, dim: 'recherche', label: 'Recherches' },
];
function repAudience(t, nets) {
  const net = nets.length === 1 ? nets[0] : 'tt';
  const l = (STATE.audience || []).filter(a => a.net === net);
  if (!l.length) return R(`<p>Pas de relevé d’audience pour ${NET_BY_KEY[net].label}.</p>`, { page: 'reseaux' });
  const der = chMax(l.map(a => ymd(a.d))), cur = l.filter(a => ymd(a.d) === der);
  const voulues = CH_DIMS.filter(d => d.re.test(t));
  const dims = (voulues.length ? voulues : CH_DIMS.slice(0, 3)).map(d => ({ ...d, l: cur.filter(a => norm(a.dim) === d.dim || norm(a.dim).startsWith(d.dim.split(' ')[0])) })).filter(d => d.l.length);
  if (!dims.length) return R(`<p>Cette dimension n’est pas dans le relevé du ${chJour(der)}.</p>`);
  const periode = cur[0] && cur[0].periode;
  return R(`<p>Audience <b>${NET_BY_KEY[net].label}</b> de POA (relevé du ${chJour(der)}${periode ? `, ${chE(periode)}` : ''}) :</p>
    ${dims.map(d => `<p class="ch-net"><b>${d.label}</b></p>${tableau(['Segment', 'Part'], d.l.slice().sort((a, b) => b.v - a.v).slice(0, 6).map(a => [chE(a.seg), pct(a.v, 1)]))}`).join('')}`,
  { page: 'reseaux', suggestions: ['Genre de notre audience TikTok', 'Pays de notre audience TikTok'] });
}

/* ---------- SEO, ASO, publicités (page SEO & SEA) ---------- */
const chRang = n => (n === 1 ? '1er' : `${n}e`);
const seoDispo = () => typeof SEOD !== 'undefined' && !!SEOD.data;
function repSansSeo() {
  if (typeof SEOD !== 'undefined' && SEOD.loading) return R('<p>Les données SEO sont en cours de chargement. Repose ta question dans quelques secondes.</p>');
  if (typeof SEOD !== 'undefined' && SEOD.error === 'script') return R('<p>La partie SEO & SEA n’est pas encore branchée dans Apps Script (fichier SEO et ligne <code>action=seo</code> dans doGet).</p>');
  return repSansIntel();
}
function chMotCle(t) {
  const q = /[«"“]\s*([^»"”]+?)\s*[»"”]/.exec(t);
  const mots = seoDispo() ? SEOD.data.motscles : [];
  if (q) return mots.find(m => chN(m.mot) === chN(q[1])) || { mot: q[1].trim(), libre: true };
  return mots.slice().sort((a, b) => b.mot.length - a.mot.length).find(m => t.includes(chN(m.mot))) || null;
}
function repSeo(t, compte) {
  if (!seoDispo()) return repSansSeo();
  const D = SEOD.data, j = seoDernier(D.joursSerp), jp = seoAvant(D.joursSerp);
  if (!j) return R('<p>Pas encore de relevé Google. Le premier arrive dimanche vers 3 h.</p>', { page: 'seo' });
  const kw = chMotCle(t);
  if (kw) {
    const top = D.serp.filter(x => x.d === j && chN(x.kw) === chN(kw.mot) && x.type === 'organique').sort((a, b) => a.pos - b.pos);
    if (!top.length) return R(`<p>« ${chE(kw.mot)} » ne fait pas partie des mots-clés relevés. Ajoute-le dans l’onglet SEO_motscles du Google Sheet.</p>`, { page: 'seo' });
    const ads = D.serp.filter(x => x.d === j && chN(x.kw) === chN(kw.mot) && x.type === 'annonce');
    return R(`<p>Top Google sur <b>« ${chE(kw.mot)} »</b> (relevé du ${chJourCourt(j)}) :</p>
      ${liste(top.slice(0, 5).map(x => `<b>${x.pos}.</b> ${lienExt(x.url, chE(x.conc || x.dom))} <span class="ch-muted">${chE(court(x.titre, 70))}</span>`))}
      ${top.some(x => x.conc && x.pos > 5) ? `<p class="ch-muted">Plus bas : ${top.filter(x => x.conc && x.pos > 5).map(x => `${chE(x.conc)} ${chRang(x.pos)}`).join(', ')}</p>` : ''}
      ${ads.length ? `<p>${plur(ads.length, 'annonce')} au-dessus des résultats : ${[...new Set(ads.map(a => a.conc || a.dom))].map(chE).join(', ')}.</p>` : '<p class="ch-muted">Aucune annonce Google sur cette recherche.</p>'}`,
    { page: 'seo', suggestions: ['Part de voix Google', 'Territoires libres pour POA'] });
  }
  if (/libre|opportunit|territoire/.test(t)) {
    const l = territoiresLibres(j);
    return R(l.length ? `<p>${plur(l.length, 'recette')} « en mieux » sans aucune app concurrente dans le top 10 :</p>${liste(l.map(x => `<b>${chE(x.kw)}</b> <span class="ch-muted">top 3 : ${x.top.slice(0, 3).map(y => chE(y.conc || y.dom)).join(', ')}</span>`))}`
      : '<p>Toutes les recettes suivies ont au moins une app concurrente dans le top 10.</p>', { page: 'seo' });
  }
  if (compte) {
    const l = D.serp.filter(x => x.d === j && x.conc === compte.nom && x.type === 'organique').sort((a, b) => a.pos - b.pos);
    const pv = partDeVoix(j, 'tous').parts.find(p => p.nom === compte.nom), pvp = jp ? partDeVoix(jp, 'tous').parts.find(p => p.nom === compte.nom) : null;
    if (!l.length) return R(`<p><b>${chE(compte.nom)}</b> n’est dans aucun top 10 Google sur nos mots-clés au ${chJourCourt(j)}${compte.type === 'nous' ? ' (normal tant que poa-food.fr n’est pas en ligne)' : ''}.</p>`, { page: 'seo' });
    const meilleur = {}; l.forEach(x => { if (!(x.kw in meilleur)) meilleur[x.kw] = x; });
    return R(`<p><b>${chE(compte.nom)}</b> sur Google (relevé du ${chJourCourt(j)}) : présent dans le top 10 sur <b>${plur(Object.keys(meilleur).length, 'mot-clé', 'mots-clés')}</b>, part de voix <b>${pct(pv ? pv.v : 0, 1)}</b>${pvp ? ` (${pct(pvp.v, 1)} au relevé précédent)` : ''}.</p>
      ${liste(Object.values(meilleur).slice(0, 8).map(x => `${chRang(x.pos)} sur « ${chE(x.kw)} » ${lienExt(x.url, 'page')}`))}`, { page: 'seo', suggestions: concPubs().some(c => c.nom === compte.nom) ? [`Pubs de ${compte.nom}`, 'Territoires libres pour POA'] : ['Territoires libres pour POA', 'Part de voix Google'] });
  }
  const pv = partDeVoix(j, 'tous');
  return R(`<p>Part de voix sur Google (${plur(pv.mots, 'mot-clé', 'mots-clés')}, relevé du ${chJourCourt(j)}) :</p>${tableau(['Site', 'Clics estimés'], pv.parts.slice(0, 8).map(p => [chE(p.nom), pct(p.v, 1)]))}
    ${source('Chaque position vaut une part de clics estimée (n°1 ≈ 28 %, n°10 ≈ 1,5 %).')}`, { page: 'seo', suggestions: ['Territoires libres pour POA', 'Qui est premier sur « lasagnes healthy » ?'] });
}
function repAso(t, compte) {
  if (!seoDispo()) return repSansSeo();
  const stores = /play|android/.test(t) ? ['Google Play'] : /app ?store|apple|iphone|ios/.test(t) ? ['App Store'] : ['App Store', 'Google Play'];
  if (compte) {
    const lignes = stores.map(st => { const f = dernieresFiches(st).find(x => x.conc === compte.nom);
      return f ? `<b>${st}</b> : <b>${f.note === null ? '·' : fr(f.note, 2) + ' ★'}</b>, ${f.avis === null ? '·' : fr(f.avis)} avis${f.dAvis !== null ? ` (${signe(f.dAvis)}${fr(f.dAvis)} depuis le relevé précédent)` : ''}${f.maj ? `, mise à jour le ${chJourCourt(f.maj)}` : ''}` : `<b>${st}</b> : pas de fiche suivie`; });
    const pos = SEOD.data.aso.filter(a => a.conc === compte.nom && stores.includes(a.store) && a.d === seoDernier(SEOD.data.joursAso)).sort((a, b) => a.pos - b.pos).slice(0, 6);
    return R(`<p><b>${chE(compte.nom)}</b> dans les stores :</p>${liste(lignes)}${pos.length ? `<p>Meilleures positions :</p>${liste(pos.map(a => `${chRang(a.pos)} sur « ${chE(a.kw)} » (${a.store})`))}` : ''}`, { page: 'seo', suggestions: [`Pubs de ${compte.nom}`, 'Notes des apps sur Google Play'] });
  }
  return R(stores.map(st => `<p class="ch-net"><b>${st}</b></p>${tableau(['App', 'Note', 'Avis'], dernieresFiches(st).map(f => [chE(f.conc), f.note === null ? '·' : fr(f.note, 2), f.avis === null ? '·' : fr(f.avis)]))}`).join(''), { page: 'seo' });
}
function repPubs(t, compte) {
  if (!seoDispo()) return repSansSeo();
  const D = SEOD.data;
  if (compte && compte.type !== 'nous') {
    const l = D.annonces.filter(a => a.conc === compte.nom && a.src !== 'google_recherche').sort((a, b) => (b.jours || 0) - (a.jours || 0));
    const kws = [...new Set(D.annonces.filter(a => a.conc === compte.nom && a.src === 'google_recherche').map(a => a.kw))];
    if (!l.length && !kws.length) return R(`<p>Aucune publicité de <b>${chE(compte.nom)}</b> relevée (Meta et Google, France).</p>`, { page: 'seo' });
    const m = l.filter(a => a.src === 'meta').length, g = l.filter(a => a.src === 'google_ads').length;
    return R(`<p><b>${chE(compte.nom)}</b> : ${plur(m, 'pub')} Meta et ${plur(g, 'pub')} Google relevées${kws.length ? `, et des annonces sur ${plur(kws.length, 'de nos mots-clés', 'de nos mots-clés')} (${kws.slice(0, 4).map(k => `« ${chE(k)} »`).join(', ')})` : ''}.</p>
      ${l.length ? `<p>Les plus anciennes (souvent les plus rentables) :</p>${liste(l.slice(0, 3).map(a => `<b>${a.jours ? fr(a.jours) + ' j' : '·'}</b> · ${a.src === 'meta' ? 'Meta' : 'Google'}${a.format ? ` · ${chE(a.format)}` : ''}${a.texte ? `<br><span class="ch-muted">« ${chE(court(a.texte, 110))} »</span>` : ''}`))}` : ''}`,
    { page: 'seo', suggestions: ['Qui fait le plus de pubs ?', `Fiche de ${compte.nom}`] });
  }
  const rows = concPubs().map(c => [c.nom, D.annonces.filter(a => a.conc === c.nom && a.src === 'meta').length, D.annonces.filter(a => a.conc === c.nom && a.src === 'google_ads').length])
    .sort((a, b) => (b[1] + b[2]) - (a[1] + a[2]));
  return R(`<p>Publicités relevées par concurrent :</p>${tableau(['Concurrent', 'Meta', 'Google'], rows.map(r => [chE(r[0]), fr(r[1]), fr(r[2])]))}${source('Meta Ad Library et Google Ads Transparency Center, France, relevés toutes les deux semaines.')}`, { page: 'seo' });
}

const CH_MOTS_COMMUNS = new Set(('publication publications posts post videos video reels reel carrousels carrousel vues abonnes abonnement followers poa nous notre nos instagram insta tiktok facebook '
  + 'mois semaine semaines jour jours annee engagement interactions interaction audience visites clics compte comptes concurrents concurrent veille presse donnees chiffres '
  + 'notre audience rythme frequence formats format alertes alerte fiche meilleures meilleurs meilleure meilleur debut lancement toujours temps quoi cette ces son ses leur leurs '
  + 'puis aussi plus moins ' + CH_MOIS.join(' ')).split(' '));
function chNomInconnu(t) {
  const m = /\b(?:de|chez|du|pour|sur)\s+@?([a-z][a-z0-9._]{2,})/g;
  let x;
  while ((x = m.exec(t))) { if (!CH_MOTS_COMMUNS.has(x[1]) && !CH_NETS.some(n => n.re.test(x[1])) && !/^\d/.test(x[1])) return x[1]; }
  return null;
}

/* ============================================================
   MOTEUR
   ============================================================ */
function chIntent(t) { const x = CH_INTENTS.find(([, re]) => re.test(t)); return x ? x[0] : null; }

function repondre(question) {
  const t = chN(question);
  if (!t) return repAide();
  const suite = /^(et|puis|aussi|meme chose|pareil)\b/.test(t) || /\b(son|sa|ses|leur|leurs|il|elle|eux)\b/.test(t);
  let intent = chIntent(t);
  let compte = chTrouverCompte(t);
  const netsDits = CH_NETS.filter(n => n.re.test(t));
  const p = chPeriode(t);
  const concurrentsPluriel = /concurrents|tout le monde|tous les comptes/.test(t);

  if (!compte && suite && CHAT.ctx.compte) compte = CHAT.ctx.compte;
  if (!intent && (compte || netsDits.length || p) && CHAT.ctx.intent) intent = CHAT.ctx.intent;
  if (intent === 'aide') return repAide();
  if (intent === 'fraicheur') return repFraicheur();
  if (!intent) {
    if (compte && compte.type !== 'nous') intent = 'fiche';
    else return R(`<p>Je n’ai pas compris la question. Essaie avec un compte, un indicateur et une période, par exemple :</p>`,
      { suggestions: compte ? [`Rythme de publication de ${compte.nom}`, `Abonnés de ${compte.nom}`] : CH_SUGGESTIONS_BASE.slice(0, 4) });
  }

  if (['seo', 'aso', 'pubs'].includes(intent)) CHAT.ctx = { compte, net: CHAT.ctx.net, intent };
  if (intent === 'seo') return repSeo(t, compte);
  if (intent === 'aso') return repAso(t, compte);
  if (intent === 'pubs') return repPubs(t, compte);
  // Un nom de compte que je ne reconnais pas (« rythme de Kiabi ») : ne pas répondre sur POA à la place
  if (!compte) {
    const inconnu = chNomInconnu(t);
    if (inconnu && !intelDispo()) return repSansIntel();
    if (inconnu) return R(`<p>Je ne trouve pas de compte « ${chE(inconnu)} » dans la veille. Comptes suivis : ${chComptes().map(c => chE(c.nom)).join(', ')}.</p>
      <p class="ch-muted">Pour en ajouter un, renseigne-le dans l’onglet Concurrents_config du Google Sheet.</p>`);
  }
  const concurrent = compte && compte.type !== 'nous';
  const besoinIntel = concurrent || concurrentsPluriel || ['compare', 'fiche', 'alertes', 'veille', 'reco'].includes(intent);
  if (besoinIntel && !intelDispo() && !(intent === 'fiche' && compte && !concurrent)) return repSansIntel();
  CHAT.ctx = { compte, net: netsDits[0] ? netsDits[0].key : CHAT.ctx.net, intent };

  if (intent === 'reco') return repReco();
  if (intent === 'alertes') return repAlertes(compte, p);
  if (intent === 'veille') return repVeille(compte, p);
  if (intent === 'compare' || (concurrentsPluriel && !concurrent && ['rythme', 'abonnes', 'engagement'].includes(intent))) {
    const nets = netsDits.filter(n => n.key !== 'Facebook').map(n => n.key);
    if (concurrentsPluriel && intent === 'abonnes') return repCompare('abonnes ' + t, nets, p);
    if (concurrentsPluriel && intent === 'engagement') return repCompare('engagement ' + t, nets, p);
    return repCompare(t, nets, p);
  }

  if (concurrent) {
    const nets = (netsDits.length ? netsDits.map(n => n.key) : chNetsCompte(compte)).filter(n => n !== 'Facebook' && chHandle(compte, n));
    if (!nets.length) return R(`<p>${chE(compte.nom)} n’est suivi que sur ${chNetsCompte(compte).join(' et ') || 'aucun réseau'}.</p>`);
    switch (intent) {
      case 'fiche': return repFiche(compte);
      case 'abonnes': return abonnesConcurrent(compte, nets, p);
      case 'engagement': return engagementConcurrent(compte, nets, p);
      case 'top': return topConcurrent(compte, nets, p);
      case 'formats': return formatsConcurrent(compte, nets, p);
      case 'audience': return R(`<p>L’audience détaillée (âge, genre, pays) n’est visible que pour nos propres comptes. Pour ${chE(compte.nom)}, je peux te donner ses abonnés, son rythme ou son engagement.</p>`, { suggestions: [`Abonnés de ${compte.nom}`, `Rythme de publication de ${compte.nom}`] });
      default: return rythmeConcurrent(compte, nets, p);
    }
  }

  // POA
  const netsPoa = netsDits.length ? netsDits.map(n => n.poa) : NETS.map(n => n.key);
  switch (intent) {
    case 'rythme': return rythmePoa(netsPoa, p);
    case 'top': return topPoa(netsPoa, p);
    case 'engagement': return engagementPoa(netsPoa, p);
    case 'audience': return repAudience(t, netsDits.length ? netsPoa : ['tt']);
    case 'fiche': return R('<p>La fiche éditoriale existe pour les concurrents. Pour POA, demande plutôt nos vues, notre rythme ou nos meilleures publications.</p>', { suggestions: ['Nos meilleures publications ce mois-ci'] });
    case 'formats': return R('<p>Le détail par format n’est relevé que pour les concurrents. Pour POA, regarde nos meilleures publications.</p>', { suggestions: ['Nos meilleures publications ce mois-ci', 'Formats de Jow'] });
    case 'abonnes': return repPoa('abonnes ' + t, netsPoa, p);
    default: return repPoa(t, netsPoa, p);
  }
}

/* ============================================================
   INTERFACE
   ============================================================ */
function chatMonter() {
  if ($('chat-fab')) return;
  document.body.insertAdjacentHTML('beforeend', `
    <button type="button" class="chat-fab" id="chat-fab" aria-haspopup="dialog" aria-controls="chat-panel" title="Poser une question sur les données">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/><path d="M9 10.5h6M9 13.5h4"/></svg><span>Une question ?</span>
    </button>
    <section class="chat-panel" id="chat-panel" role="dialog" aria-modal="false" aria-labelledby="chat-title" hidden>
      <header class="chat-head">
        <div><h2 id="chat-title">Questions sur les données</h2><p>Réponses calculées sur les chiffres du dashboard, sans IA</p></div>
        <button type="button" class="icon-btn" id="chat-close" aria-label="Fermer"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button>
      </header>
      <div class="chat-log" id="chat-log" aria-live="polite"></div>
      <form class="chat-form" id="chat-form" autocomplete="off">
        <label class="sr-only" for="chat-input">Ta question</label>
        <input id="chat-input" type="text" maxlength="200" placeholder="Ex. : rythme de publication de Jow" enterkeyhint="send">
        <button type="submit" class="btn" aria-label="Envoyer"><svg viewBox="0 0 24 24"><path d="M5 12h14M13 6l6 6-6 6"/></svg></button>
      </form>
    </section>`);
  $('chat-fab').addEventListener('click', () => chatOuvrir(!CHAT.open));
  $('chat-close').addEventListener('click', () => chatOuvrir(false));
  $('chat-form').addEventListener('submit', e => { e.preventDefault(); const v = $('chat-input').value.trim(); if (v) { $('chat-input').value = ''; chatPoser(v); } });
  $('chat-log').addEventListener('click', e => {
    const s = e.target.closest('[data-ch-q]'); if (s) { chatPoser(s.dataset.chQ); return; }
    const g = e.target.closest('[data-ch-page]'); if (g) { location.hash = g.dataset.chPage; if (window.innerWidth <= 640) chatOuvrir(false); }
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && CHAT.open) { chatOuvrir(false); $('chat-fab').focus(); } });
}

function chatOuvrir(oui) {
  CHAT.open = oui;
  $('chat-panel').hidden = !oui;
  $('chat-fab').classList.toggle('on', oui);
  $('chat-fab').setAttribute('aria-expanded', String(oui));
  document.body.classList.toggle('chat-open', oui);
  if (oui) {
    if (!$('chat-log').children.length) chatBot(R(`<p>Bonjour ! Pose-moi une question sur les chiffres de POA, des concurrents ou de la veille.</p>`, { suggestions: chatSuggestionsAccueil() }));
    setTimeout(() => $('chat-input').focus(), 30);
  }
}

function chatSuggestionsAccueil() {
  if (!intelDispo()) return ['Nos vues Instagram ce mois-ci', 'Notre rythme de publication', 'Âge de notre audience TikTok', 'Les données sont à jour jusqu’à quand ?'];
  const noms = INTEL.data.comptes.filter(c => c.type !== 'nous' && c.actif).map(c => c.nom);
  const a = noms[0] || 'Jow', b = noms[1] || a;
  return [`Rythme de publication de ${a}`, 'Qui publie le plus sur Instagram ?', `Pubs de ${b}`, 'Part de voix Google', 'Nos vues Instagram ce mois-ci'];
}

function chatBulle(cls, html) {
  const log = $('chat-log');
  log.insertAdjacentHTML('beforeend', `<div class="chat-msg ${cls}">${html}</div>`);
  // une réponse se lit depuis son début, pas depuis sa fin
  const el = log.lastElementChild, q = el.previousElementSibling;
  log.scrollTop = cls === 'bot' && q ? Math.max(0, q.offsetTop - 8) : log.scrollHeight;
}
function chatBot(r) {
  const sugg = (r.suggestions || []).slice(0, 4);
  chatBulle('bot', `${r.html}${r.page ? `<p class="ch-actions"><button type="button" class="link-btn" data-ch-page="${r.page}">Voir la page ${chE(chNomPage(r.page))}</button></p>` : ''}
    ${sugg.length ? `<div class="ch-sugg">${sugg.map(s => `<button type="button" class="chip" data-ch-q="${chE(s)}">${chE(s)}</button>`).join('')}</div>` : ''}`);
}
function chNomPage(id) { const p = $(`page-${id}`); return p ? p.dataset.title.replace('&amp;', '&') : id; }

function chatPoser(q) {
  chatBulle('user', `<p>${chE(q)}</p>`);
  let r;
  try { r = repondre(q); }
  catch (e) { console.error('Assistant :', e); r = R('<p>Je n’ai pas réussi à calculer cette réponse avec les données actuelles. Reformule ou précise le compte et le réseau.</p>'); }
  CHAT.hist.push({ q, t: Date.now() });
  chatBot(r);
}

document.addEventListener('DOMContentLoaded', chatMonter);
