import { Link } from '@tanstack/react-router'
import {
  ArrowRight, ArrowUpRight, CalendarDays, Check, ChevronRight,
  Database, MapPin, Medal, ShieldCheck, Sparkles, Trophy, Users,
} from 'lucide-react'

export type SectionVariant = 'competition' | 'matches' | 'players' | 'clubs' | 'cards' | 'club' | 'player' | 'match' | 'search'

export interface SectionPageProps {
  eyebrow: string
  title: string
  description: string
  nextSteps: string[]
  adminOnly?: boolean
  variant?: SectionVariant
  query?: string
}

const standings = [
  { pos: 1, name: 'ASEC Mimosas', short: 'A', played: 12, wins: 8, draws: 3, losses: 1, goals: '21 / 9', diff: '+12', points: 27, tone: 'gold' },
  { pos: 2, name: 'AFAD Plateau', short: 'A', played: 12, wins: 7, draws: 3, losses: 2, goals: '18 / 10', diff: '+8', points: 24, tone: 'blue' },
  { pos: 3, name: 'FC San Pedro', short: 'S', played: 12, wins: 6, draws: 4, losses: 2, goals: '16 / 10', diff: '+6', points: 22, tone: 'orange' },
  { pos: 4, name: 'Stade d’Abidjan', short: 'S', played: 12, wins: 6, draws: 2, losses: 4, goals: '15 / 14', diff: '+1', points: 20, tone: 'navy' },
  { pos: 5, name: 'Stella Club', short: 'S', played: 12, wins: 5, draws: 4, losses: 3, goals: '14 / 13', diff: '+1', points: 19, tone: 'green' },
  { pos: 6, name: 'Lys Sassandra', short: 'L', played: 12, wins: 4, draws: 4, losses: 4, goals: '13 / 13', diff: '0', points: 16, tone: 'blue' },
  { pos: 7, name: 'Racing Club Abidjan', short: 'R', played: 12, wins: 4, draws: 3, losses: 5, goals: '11 / 13', diff: '−2', points: 15, tone: 'orange' },
]

const fixtures = [
  { day: 'SAM. 19 DÉC.', time: '17:00', home: 'ASEC Mimosas', away: 'AFAD Plateau', score: '2 – 1', status: 'Terminé', tone: 'finished' },
  { day: 'DIM. 20 DÉC.', time: '16:00', home: 'FC San Pedro', away: 'Stade d’Abidjan', score: '— : —', status: 'À venir', tone: 'upcoming' },
  { day: 'DIM. 20 DÉC.', time: '18:00', home: 'Stella Club', away: 'Lys Sassandra', score: '— : —', status: 'À venir', tone: 'upcoming' },
  { day: 'SAM. 12 DÉC.', time: '15:30', home: 'AFAD Plateau', away: 'Stella Club', score: '1 – 1', status: 'Terminé', tone: 'finished' },
]

const clubs = [
  { name: 'ASEC Mimosas', city: 'Abidjan · Sol Béni', tag: '1er', tone: 'gold', slug: 'asec-mimosas' },
  { name: 'AFAD Plateau', city: 'Abidjan · Plateau', tag: '2e', tone: 'blue', slug: 'afad-plateau' },
  { name: 'FC San Pedro', city: 'San-Pédro', tag: '3e', tone: 'orange', slug: 'fc-san-pedro' },
  { name: 'Stade d’Abidjan', city: 'Abidjan · Treichville', tag: '4e', tone: 'navy', slug: 'stade-abidjan' },
  { name: 'Stella Club', city: 'Abidjan · Adjamé', tag: '5e', tone: 'green', slug: 'stella-club' },
  { name: 'Lys Sassandra', city: 'Sassandra', tag: '6e', tone: 'blue', slug: 'lys-sassandra' },
]

const players = [
  { name: 'Koffi Yao', position: 'Milieu · N°8', club: 'ASEC Mimosas', rating: 93, goals: 12, tone: 'gold' },
  { name: 'A. Diallo', position: 'Gardien · N°1', club: 'AFAD Plateau', rating: 87, goals: 0, tone: 'blue' },
  { name: 'M. Kouadio', position: 'Défenseur · N°4', club: 'FC San Pedro', rating: 85, goals: 2, tone: 'orange' },
  { name: 'S. Koné', position: 'Attaquant · N°9', club: 'Stade d’Abidjan', rating: 89, goals: 8, tone: 'navy' },
]

const seasons = [
  { year: '2024 — Présent', club: 'ASEC Mimosas', note: '62 matchs · 19 buts', tone: 'gold' },
  { year: '2022 — 2024', club: 'FC San Pedro', note: '48 matchs · 11 buts', tone: 'orange' },
  { year: '2020 — 2022', club: 'Académie MimoSifcom', note: 'Formation', tone: 'green' },
]

function DemoLabel() {
  return <div className="demo-banner"><span className="demo-pulse" /> DONNÉES FICTIVES <span>·</span> Simulation de la saison 2026/27</div>
}

function PageTitle({ eyebrow, title, description }: Pick<SectionPageProps, 'eyebrow' | 'title' | 'description'>) {
  return <header className="sport-page-heading"><div><p className="eyebrow">{eyebrow}</p><h1>{title}</h1><p className="section-description">{description}</p></div><span className="sport-season-pill">LIGUE 1 · 2026/27</span></header>
}

function Crest({ tone, children }: { tone: string; children: string }) {
  return <span className={`demo-crest ${tone}`} aria-hidden="true">{children}</span>
}

function DemoTable() {
  return <div className="demo-table-wrap"><table className="demo-table"><thead><tr><th>#</th><th>CLUB</th><th>MJ</th><th>V</th><th>N</th><th>D</th><th>BP / BC</th><th>DIFF</th><th>PTS</th></tr></thead><tbody>{standings.map((team) => <tr key={team.name} className={team.pos === 1 ? 'leader-row' : ''}><td>{String(team.pos).padStart(2, '0')}</td><td><Link to="/clubs/$clubSlug" params={{ clubSlug: team.pos === 1 ? 'asec-mimosas' : 'afad-plateau' }} className="demo-table-club"><Crest tone={team.tone}>{team.short}</Crest><strong>{team.name}</strong></Link></td><td>{team.played}</td><td>{team.wins}</td><td>{team.draws}</td><td>{team.losses}</td><td>{team.goals}</td><td>{team.diff}</td><td><strong>{team.points}</strong></td></tr>)}</tbody></table></div>
}

function CompetitionContent() {
  return <>
    <section className="competition-banner"><div><p className="eyebrow"><Trophy size={15} /> LIGUE 1 LONACI · SAISON 2026/27</p><h2>Le classement</h2><p>La hiérarchie du championnat en un coup d’œil.</p></div><span className="round-pill">JOURNÉE 12 / 30</span></section>
    <div className="podium-row">{standings.slice(0, 3).map((team, index) => <article className={`podium-card podium-${index + 1}`} key={team.name}><span className="podium-place">{index === 0 ? '★ 1er' : `${index + 1}e`}</span><Crest tone={team.tone}>{team.short}</Crest><strong>{team.name}</strong><b>{team.points} <small>pts</small></b><span>{team.played} MJ · {team.diff} diff.</span></article>)}</div>
    <section className="sport-panel"><div className="panel-heading"><div><p className="eyebrow">TABLEAU COMPLET</p><h2>Général</h2></div><span className="round-pill">12 MATCHS JOUÉS</span></div><DemoTable /></section>
    <div className="sport-stats-grid"><Stat label="Buts marqués" value="184" note="15,3 par journée" /><Stat label="Clean sheets" value="42" note="Sur les 12 journées" /><Stat label="Meilleur buteur" value="Koffi Yao" note="12 buts · simulation" /></div>
  </>
}

function Stat({ label, value, note }: { label: string; value: string; note: string }) {
  return <article className="sport-stat"><span>{label}</span><strong>{value}</strong><small>{note}</small></article>
}

function FixtureCard({ fixture }: { fixture: typeof fixtures[number] }) {
  return <article className="match-list-card"><div className="match-date"><strong>{fixture.day}</strong><span>{fixture.time} · Stade Félix-Houphouët-Boigny</span></div><div className="match-sides"><span><Crest tone="gold">A</Crest><strong>{fixture.home}</strong></span><b>{fixture.score}</b><span className="side-away"><Crest tone="blue">A</Crest><strong>{fixture.away}</strong></span></div><span className={`match-state ${fixture.tone}`}>{fixture.status}</span></article>
}

function MatchesContent() {
  return <>
    <section className="sport-match-feature"><div className="feature-topline"><span className="eyebrow">JOURNÉE 12 · MATCH À LA UNE</span><span className="match-state finished">TERMINÉ · 67’</span></div><div className="feature-score"><div><Crest tone="gold">A</Crest><strong>ASEC Mimosas</strong><small>Abidjan</small></div><b>2 <i>—</i> 1</b><div><Crest tone="blue">A</Crest><strong>AFAD Plateau</strong><small>Abidjan</small></div></div><div className="feature-location"><MapPin size={16} /> Stade Félix-Houphouët-Boigny <span>·</span> Abidjan</div></section>
    <div className="sport-panel"><div className="panel-heading"><div><p className="eyebrow">LIGUE 1 LONACI</p><h2>Calendrier & résultats</h2></div><span className="round-pill">JOURNÉE 12</span></div><div className="match-list">{fixtures.map((fixture) => <FixtureCard key={`${fixture.home}-${fixture.away}`} fixture={fixture} />)}</div></div>
  </>
}

function ClubsContent() {
  return <><div className="sport-filter-row"><span className="round-pill active">LIGUE 1</span><span className="round-pill">12 CLUBS</span><span className="sport-filter-note">Saison fictive · 2026/27</span></div><div className="sport-club-grid">{clubs.map((club) => <Link to="/clubs/$clubSlug" params={{ clubSlug: club.slug }} className="sport-club-card" key={club.slug}><div className={`sport-club-art ${club.tone}`}><Crest tone={club.tone}>{club.name.slice(0, 1)}</Crest><span>{club.tag}</span></div><div className="sport-club-info"><strong>{club.name}</strong><span><MapPin size={13} />{club.city}</span><small><Users size={13} /> 28 joueurs · Effectif démo</small></div><ChevronRight size={17} /></Link>)}</div></>
}

function PlayersContent() {
  return <><section className="player-spotlight"><div className="player-spotlight-copy"><p className="eyebrow">JOUEUR À SUIVRE · ASE C ABIDJAN</p><h2>Koffi<br />Yao</h2><p>Milieu de terrain · N°8<br />International ivoirien · Profil fictif</p><Link to="/joueurs/$playerSlug" params={{ playerSlug: 'koffi-yao' }} className="sport-button">Voir son profil <ArrowRight size={16} /></Link></div><div className="player-rating"><span>NOTE ONZE CI</span><strong>93</strong><small>/100</small></div></section><div className="sport-panel"><div className="panel-heading"><div><p className="eyebrow">LIGUE 1 · SAISON 2026/27</p><h2>Joueurs à suivre</h2></div><span className="round-pill">28 JOUEURS</span></div><div className="player-list">{players.map((player) => <Link to="/joueurs/$playerSlug" params={{ playerSlug: player.name.toLowerCase().replaceAll(' ', '-') }} className="player-list-row" key={player.name}><span className={`player-avatar ${player.tone}`}>{player.name.split(' ').map((part) => part[0]).join('')}</span><span className="player-name"><strong>{player.name}</strong><small>{player.position} · {player.club}</small></span><span className="player-goals"><strong>{player.goals}</strong><small>BUTS</small></span><span className="player-score">{player.rating}</span><ChevronRight size={16} /></Link>)}</div></div></>
}

function CardsContent() {
  const cardArt = [
    { type: 'BASE', rating: '87', color: 'base', image: 'https://hebbkx1anhila5yf.public.blob.vercel-storage.com/1797114439300-nxfj2TkGHxhRzkpgEv4FUmBOJ3kZeF.jpg' },
    { type: 'RÉVÉLATION', rating: '93', color: 'reveal', image: 'https://hebbkx1anhila5yf.public.blob.vercel-storage.com/1797114760857-ekDyvlOEDy6uXxX7voLCZdH0qpIZgz.jpg' },
    { type: 'JOUEUR DU MOIS', rating: '91', color: 'monthly', image: 'https://hebbkx1anhila5yf.public.blob.vercel-storage.com/1797114631310-yfmGmWq4wpFvZIStDo1Hv6BxsuBCxv.jpg' },
  ]
  return <><section className="collection-intro"><span className="collection-icon"><Sparkles size={20} /></span><div><strong>Les talents ont leur carte.</strong><p>Des cartes de collection fictives qui célèbrent les joueurs du championnat.</p></div><span className="round-pill">COLLECTION 2026/27</span></section><div className="collectible-grid">{cardArt.map((card) => <article className={`collectible-card ${card.color}`} key={card.type}><div className="collectible-image"><img src={card.image} alt={`Carte de démonstration ${card.type} de Koffi Yao`} loading="lazy" /><span className="collectible-rating">{card.rating}</span><span className="collectible-type">{card.type}</span></div><div className="collectible-details"><span>ASEC MIMOSAS · MC</span><strong>Koffi Yao</strong><div><span>VIT <b>82</b></span><span>TIR <b>80</b></span><span>PAS <b>84</b></span><span>DRI <b>85</b></span></div></div></article>)}</div></>
}

function ClubContent() {
  return <><section className="club-profile-banner"><div className="club-profile-crest"><Crest tone="gold">A</Crest><div><span className="eyebrow">FICHE CLUB · PROFIL FICTIF</span><h2>ASEC Mimosas</h2><p>Abidjan · Côte d’Ivoire · Fondé en 1948</p></div></div><div className="club-profile-tags"><span>🏟 Stade Félix-Houphouët-Boigny</span><span>1er · 27 points</span><span>Entraîneur · Ibrahim Traoré</span></div></section><div className="club-summary-strip"><Stat label="Points" value="27" note="1er au classement" /><Stat label="Matchs joués" value="12" note="Saison 2026/27" /><Stat label="Victoires" value="8" note="Simulation" /><Stat label="Défaites" value="1" note="Simulation" /></div><div className="detail-columns"><section className="sport-panel"><div className="panel-heading"><div><p className="eyebrow">EFFECTIF 2026/27</p><h2>Joueurs à suivre</h2></div><Link to="/joueurs" className="panel-link">Tout l’effectif <ArrowUpRight size={14} /></Link></div>{players.slice(0, 3).map((player) => <Link to="/joueurs/$playerSlug" params={{ playerSlug: 'koffi-yao' }} className="compact-person" key={player.name}><span className={`player-avatar ${player.tone}`}>{player.name[0]}</span><span><strong>{player.name}</strong><small>{player.position}</small></span><span className="compact-rating">{player.rating}</span></Link>)}</section><section className="sport-panel"><div className="panel-heading"><div><p className="eyebrow">DERNIERS RÉSULTATS</p><h2>Matchs du club</h2></div><Link to="/matchs" className="panel-link">Calendrier <ArrowRight size={14} /></Link></div>{fixtures.slice(0, 3).map((fixture) => <FixtureCard key={fixture.home} fixture={fixture} />)}</section></div></>
}

function PlayerContent() {
  return <><section className="player-profile-hero"><div className="player-profile-copy"><span className="eyebrow">PROFIL JOUEUR · DONNÉES FICTIVES</span><h2>Koffi Yao</h2><p>MILIEU DE TERRAIN (MC) · N°8</p><div className="player-profile-meta"><span>CI · Côte d’Ivoire</span><span>ASEC Mimosas</span><span>23 ans · 1,82 m</span></div></div><div className="player-profile-score"><span>NOTE ONZE CI</span><strong>93</strong><small>sur 100</small></div></section><nav className="profile-tabs" aria-label="Sections du profil"><a href="#stats">Vue d’ensemble</a><a href="#stats">Statistiques</a><a href="#career">Carrière</a><Link to="/cartes">Cartes ONZE CI</Link></nav><div className="detail-columns"><section className="sport-panel" id="stats"><div className="panel-heading"><div><p className="eyebrow">SAISON 2026/27</p><h2>Statistiques</h2></div></div><div className="player-stat-grid"><Stat label="Matchs" value="28" note="26 titularisations" /><Stat label="Buts" value="12" note="Meilleur buteur du club" /><Stat label="Passes D." value="9" note="Cette saison" /><Stat label="Minutes" value="2 340" note="Temps de jeu" /></div><div className="player-strengths"><span>Vitesse <b>91</b></span><span>Tir <b>87</b></span><span>Passes <b>85</b></span><span>Dribble <b>90</b></span><span>Défense <b>76</b></span><span>Physique <b>88</b></span></div></section><section className="sport-panel" id="career"><div className="panel-heading"><div><p className="eyebrow">PARCOURS</p><h2>Carrière & palmarès</h2></div></div><div className="career-list">{seasons.map((season) => <div key={season.year}><span className={`career-dot ${season.tone}`} /><strong>{season.year}</strong><span>{season.club}<small>{season.note}</small></span></div>)}</div><div className="trophy-tags"><span><Trophy size={14} /> Champion de Côte d’Ivoire · 2025</span><span><Medal size={14} /> Révélation ONZE CI · 2024</span></div></section></div><section className="sport-panel collection-panel"><div className="panel-heading"><div><p className="eyebrow">COLLECTION ONZE CI</p><h2>Ses cartes à collectionner</h2></div><Link to="/cartes" className="panel-link">Voir tout <ArrowRight size={14} /></Link></div><CardsContent /></section></>
}

function MatchContent() {
  return <><section className="sport-match-feature match-detail-feature"><div className="feature-topline"><span className="eyebrow">LIGUE 1 LONACI · JOURNÉE 12</span><span className="match-state finished">TERMINÉ · 67’</span></div><p className="match-detail-date"><CalendarDays size={15} /> Samedi 19 décembre 2026 · 17:00</p><div className="feature-score"><div><Crest tone="gold">A</Crest><strong>ASEC Mimosas</strong><small>Club à domicile</small></div><b>2 <i>—</i> 1</b><div><Crest tone="blue">A</Crest><strong>AFAD Plateau</strong><small>Club visiteur</small></div></div><div className="feature-location"><MapPin size={16} /> Stade Félix-Houphouët-Boigny <span>·</span> Abidjan</div></section><div className="detail-columns"><section className="sport-panel"><div className="panel-heading"><div><p className="eyebrow">TEMPS FORTS</p><h2>Événements du match</h2></div></div><div className="timeline-list"><div><span>12’</span><i /> <p><strong>But · ASEC Mimosas</strong><small>Koffi Yao · Frappe du droit</small></p></div><div><span>44’</span><i /> <p><strong>Égalisation · AFAD Plateau</strong><small>Y. Konaté · Jeu collectif</small></p></div><div><span>67’</span><i /> <p><strong>But · ASEC Mimosas</strong><small>Koffi Yao · Passe décisive de S. Koné</small></p></div></div></section><section className="sport-panel"><div className="panel-heading"><div><p className="eyebrow">CHIFFRES CLÉS</p><h2>Statistiques fictives</h2></div></div><div className="player-stat-grid"><Stat label="Possession" value="54%" note="ASEC Mimosas" /><Stat label="Tirs cadrés" value="7 — 4" note="ASEC — AFAD" /><Stat label="Corners" value="6 — 3" note="ASEC — AFAD" /><Stat label="Arbitre" value="K. Bamba" note="Simulation" /></div></section></div></>
}

function SearchContent({ query }: { query: string }) {
  const normalized = query.trim().toLowerCase()
  const results = [...clubs.map((club) => ({ title: club.name, meta: `Club · ${club.city}`, to: '/clubs/$clubSlug' as const, params: { clubSlug: club.slug } })), ...players.map((player) => ({ title: player.name, meta: `Joueur · ${player.position}`, to: '/joueurs/$playerSlug' as const, params: { playerSlug: 'koffi-yao' } }))].filter((item) => !normalized || item.title.toLowerCase().includes(normalized))
  return <div className="sport-panel search-panel"><div className="panel-heading"><div><p className="eyebrow">RÉSULTATS DE DÉMONSTRATION</p><h2>{query ? `Résultats pour « ${query} »` : 'Suggestions à découvrir'}</h2></div><span className="round-pill">{results.length} RÉSULTATS</span></div>{results.length ? results.map((result) => <Link to={result.to} params={result.params} className="search-result-row" key={`${result.title}-${result.meta}`}><span className="search-result-icon"><ArrowUpRight size={17} /></span><span><strong>{result.title}</strong><small>{result.meta}</small></span><ChevronRight size={16} /></Link>) : <p className="search-empty">Aucun résultat de démonstration ne correspond à « {query} ».</p>}</div>
}

function AdminContent() {
  return <div className="sport-panel admin-safe-panel"><span className="empty-mark"><ShieldCheck size={24} /></span><p className="eyebrow">ESPACE PRIVÉ</p><h2>Les outils éditoriaux restent protégés.</h2><p>Aucune action administrative n’est exposée dans cette maquette. L’authentification et les autorisations côté serveur devront être activées avant toute gestion de données.</p><div className="admin-checks"><span><Check size={15} /> Authentification requise</span><span><Check size={15} /> Autorisations serveur à configurer</span></div></div>
}

export function SectionPage({ eyebrow, title, description, nextSteps: _nextSteps, adminOnly = false, variant, query = '' }: SectionPageProps) {
  if (adminOnly) return <div className="sport-page"><DemoLabel /><PageTitle eyebrow={eyebrow} title={title} description={description} /><AdminContent /></div>
  const content = variant === 'competition' ? <CompetitionContent /> : variant === 'matches' ? <MatchesContent /> : variant === 'clubs' ? <ClubsContent /> : variant === 'players' ? <PlayersContent /> : variant === 'cards' ? <CardsContent /> : variant === 'club' ? <ClubContent /> : variant === 'player' ? <PlayerContent /> : variant === 'match' ? <MatchContent /> : variant === 'search' ? <SearchContent query={query} /> : <ClubsContent />
  return <div className="sport-page"><DemoLabel /><PageTitle eyebrow={eyebrow} title={title} description={description} />{content}<aside className="demo-disclaimer"><Database size={17} /><p><strong>Maquette de démonstration.</strong> Clubs, personnes, résultats, statistiques et horaires sont des exemples fictifs, sans valeur officielle.</p></aside></div>
}
