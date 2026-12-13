import { Link } from '@tanstack/react-router'
import { ArrowRight, CalendarDays, ChevronRight, CirclePlay, Clock3, Medal, Trophy } from 'lucide-react'

const standings = [
  { rank: 1, club: 'ASEC Mimosas', short: 'ASEC', played: 12, wins: 8, draws: 3, losses: 1, diff: '+12', points: 27, tone: 'gold' },
  { rank: 2, club: 'AFAD Plateau', short: 'AFAD', played: 12, wins: 7, draws: 3, losses: 2, diff: '+8', points: 24, tone: 'blue' },
  { rank: 3, club: 'FC San Pedro', short: 'FCSP', played: 12, wins: 6, draws: 4, losses: 2, diff: '+6', points: 22, tone: 'orange' },
  { rank: 4, club: 'Stade d’Abidjan', short: 'SDA', played: 12, wins: 6, draws: 2, losses: 4, diff: '+4', points: 20, tone: 'navy' },
  { rank: 5, club: 'Stella Club', short: 'STELLA', played: 12, wins: 5, draws: 4, losses: 3, diff: '+3', points: 19, tone: 'green' },
]

const fixtures = [
  { home: 'ASEC Mimosas', away: 'AFAD Plateau', time: 'Aujourd’hui · 17:00', score: '2 — 1', state: 'TERMINÉ' },
  { home: 'FC San Pedro', away: 'Stade d’Abidjan', time: 'Demain · 16:00', score: '— : —', state: 'À VENIR' },
  { home: 'Stella Club', away: 'RCA', time: 'Demain · 18:00', score: '— : —', state: 'À VENIR' },
]

const clubs = [
  { name: 'ASEC Mimosas', city: 'Abidjan · Sol Béni', initials: 'A', tone: 'gold' },
  { name: 'AFAD Plateau', city: 'Abidjan · Plateau', initials: 'A', tone: 'blue' },
  { name: 'FC San Pedro', city: 'San-Pédro', initials: 'S', tone: 'orange' },
  { name: 'Stade d’Abidjan', city: 'Abidjan · Treichville', initials: 'S', tone: 'navy' },
]

export function HomeDashboard() {
  return (
    <div className="dashboard-page">
      <div className="demo-banner"><span className="demo-pulse" /> MODE DÉMO <span>·</span> Données fictives pour aperçu — saison 2026/27</div>
      <section className="match-hero" aria-labelledby="match-title">
        <div className="match-hero-top"><div><p className="eyebrow">LIGUE 1 LONACI <span>·</span> JOURNÉE 12</p><h1 id="match-title">Le football<br /><span>ivoirien, en direct.</span></h1></div><span className="season-tag">SAISON 2026 — 2027</span></div>
        <div className="featured-match">
          <div className="featured-match-meta"><span><CirclePlay size={15} /> MATCH À LA UNE</span><span className="live-label">TERMINÉ · 67’</span></div>
          <div className="scoreboard">
            <div className="team-block"><span className="club-crest gold">A</span><strong>ASEC Mimosas</strong><small>Abidjan</small></div>
            <div className="score-main"><strong>2 <i>—</i> 1</strong><span>FÉLIX-HOUPHOUËT-BOIGNY</span></div>
            <div className="team-block"><span className="club-crest blue">A</span><strong>AFAD Plateau</strong><small>Abidjan</small></div>
          </div>
          <div className="match-bottom"><span><CalendarDays size={15} /> Ligue 1 · Journée 12</span><Link to="/matchs">Détails du match <ArrowRight size={15} /></Link></div>
        </div>
      </section>

      <section className="dashboard-grid" aria-label="Compétition et calendrier">
        <article className="dashboard-panel standings-panel">
          <div className="panel-heading"><div><p className="eyebrow">LA COURSE AU TITRE</p><h2><Trophy size={19} /> Classement</h2></div><Link to="/competition" className="panel-link">Tout voir <ChevronRight size={15} /></Link></div>
          <div className="standings-table" role="table" aria-label="Classement fictif de Ligue 1">
            <div className="standings-row standings-head" role="row"><span>#</span><span>CLUB</span><span>MJ</span><span>DIFF</span><span>PTS</span></div>
            {standings.map((team) => <div className={`standings-row ${team.rank === 1 ? 'top-team' : ''}`} role="row" key={team.club}><span className="rank">{String(team.rank).padStart(2, '0')}</span><span className="table-club"><span className={`mini-crest ${team.tone}`}>{team.short.slice(0, 1)}</span>{team.club}</span><span>{team.played}</span><span>{team.diff}</span><strong>{team.points}</strong></div>)}
          </div>
          <div className="panel-footnote"><span className="legend-dot" /> Places qualificatives · simulation</div>
        </article>

        <article className="dashboard-panel fixtures-panel">
          <div className="panel-heading"><div><p className="eyebrow">JOURNÉE 12</p><h2><CalendarDays size={19} /> Matchs & calendrier</h2></div><Link to="/matchs" className="panel-link">Calendrier <ChevronRight size={15} /></Link></div>
          <div className="fixture-list">{fixtures.map((fixture, index) => <div className="fixture-row" key={`${fixture.home}-${fixture.away}`}><div className="fixture-info"><span className={`fixture-status ${index === 0 ? 'finished' : ''}`}>{fixture.state}</span><small>{fixture.time}</small></div><div className="fixture-teams"><span>{fixture.home}</span><b>{fixture.score}</b><span>{fixture.away}</span></div><Clock3 size={15} className="fixture-clock" /></div>)}</div>
        </article>
      </section>

      <section className="clubs-section" aria-labelledby="clubs-title">
        <div className="panel-heading"><div><p className="eyebrow">LES ACTEURS DU CHAMPIONNAT</p><h2 id="clubs-title">Clubs à suivre</h2></div><Link to="/clubs" className="panel-link">Tous les clubs <ChevronRight size={15} /></Link></div>
        <div className="club-cards">{clubs.map((club, index) => <Link to="/clubs" className="club-card" key={club.name}><div className={`club-card-art ${club.tone}`}><span className={`club-crest ${club.tone}`}>{club.initials}</span><span className="club-index">0{index + 1}</span></div><strong>{club.name}</strong><span>{club.city}</span></Link>)}</div>
      </section>

      <section className="home-editorial-grid" aria-label="Actualités et joueurs à suivre">
        <article className="home-editorial-panel">
          <div className="panel-heading"><div><p className="eyebrow">LE MAGAZINE ONZE CI</p><h2>Actualités & éditorial</h2></div><Link to="/matchs" className="panel-link">Toute l’actualité <ChevronRight size={15} /></Link></div>
          <Link to="/matchs" className="home-story-card"><img src="/onze-match-hero.png" alt="Joueur célébrant un but dans un stade ivoirien" loading="lazy" /><span>À LA UNE · DONNÉES FICTIVES</span><strong>ASEC et AFAD se livrent un duel spectaculaire</strong><small>Lecture · 3 min</small></Link>
        </article>
        <article className="home-editorial-panel">
          <div className="panel-heading"><div><p className="eyebrow">COLLECTION 2026/27</p><h2>Joueur à suivre</h2></div><Link to="/joueurs" className="panel-link">Tous les joueurs <ChevronRight size={15} /></Link></div>
          <Link to="/joueurs/$playerSlug" params={{ playerSlug: 'koffi-yao' }} className="home-player-card"><img src="https://hebbkx1anhila5yf.public.blob.vercel-storage.com/1797114439300-nxfj2TkGHxhRzkpgEv4FUmBOJ3kZeF.jpg" alt="Carte de démonstration ONZE CI du milieu Koffi Yao" loading="lazy" /><span><small>ASEC MIMOSAS · MILIEU</small><strong>Koffi Yao</strong><em>93 <small>/ 100</small></em></span><ArrowRight size={17} /></Link>
        </article>
      </section>

      <section className="demo-disclaimer"><Medal size={18} /><p><strong>Aperçu de démonstration.</strong> Les résultats, clubs, horaires et statistiques affichés sont fictifs et ne représentent pas des résultats officiels.</p></section>
    </div>
  )
}
