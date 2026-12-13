import { createFileRoute } from '@tanstack/react-router'
import { SectionPage } from '@/components/section-page'

export const Route = createFileRoute('/administration')({
  head: () => ({ meta: [{ title: 'Administration — ONZE CI' }] }),
  component: () => <SectionPage adminOnly eyebrow="ESPACE PRIVÉ" title="Administration." description="Les outils éditoriaux et de gestion seront accessibles après mise en place de l’authentification et des autorisations côté serveur." nextSteps={['Authentification Supabase', 'Rôles administratifs vérifiés', 'Journal des modifications']} />,
})
