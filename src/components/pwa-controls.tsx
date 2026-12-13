'use client'

import { Download, Smartphone, WifiOff, X } from 'lucide-react'
import { useEffect, useState } from 'react'

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null)
  const [isInstalled, setIsInstalled] = useState(false)
  const [isIOS, setIsIOS] = useState(false)

  useEffect(() => {
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true
    setIsInstalled(isStandalone)

    const userAgent = window.navigator.userAgent.toLowerCase()
    setIsIOS(/iphone|ipad|ipod/.test(userAgent))

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault()
      setDeferredPrompt(e as BeforeInstallPromptEvent)
    }

    const handleAppInstalled = () => {
      setIsInstalled(true)
      setDeferredPrompt(null)
    }

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt)
    window.addEventListener('appinstalled', handleAppInstalled)

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt)
      window.removeEventListener('appinstalled', handleAppInstalled)
    }
  }, [])

  const install = async () => {
    if (!deferredPrompt) return false
    await deferredPrompt.prompt()
    const { outcome } = await deferredPrompt.userChoice
    if (outcome === 'accepted') {
      setIsInstalled(true)
      setDeferredPrompt(null)
      return true
    }
    return false
  }

  return {
    isInstallable: !!deferredPrompt,
    isInstalled,
    isIOS,
    install,
  }
}

export function PWAInstallButton({ compact = false }: { compact?: boolean }) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall()
  const [showIOSGuide, setShowIOSGuide] = useState(false)

  if (isInstalled) return null

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className={`pwa-install-btn${compact ? ' is-compact' : ''}`}
      >
        <Download size={14} aria-hidden="true" />
        <span>Installer ONZE CI</span>
      </button>
    )
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={`pwa-install-btn${compact ? ' is-compact' : ''}`}
        >
          <Smartphone size={14} aria-hidden="true" />
          <span>Ajouter à l&apos;écran</span>
        </button>

        {showIOSGuide && (
          <div
            className="sub-sheet-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label="Installer ONZE CI sur iOS"
            onClick={() => setShowIOSGuide(false)}
          >
            <div className="sub-sheet-card is-home" onClick={(e) => e.stopPropagation()}>
              <div className="sub-sheet-header">
                <div>
                  <span className="sub-sheet-kicker">INSTALLATION PWA</span>
                  <h3 className="sub-sheet-title">Installer ONZE CI sur iPhone</h3>
                </div>
                <button
                  type="button"
                  className="sub-sheet-close"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Fermer"
                >
                  <X size={18} />
                </button>
              </div>
              <p className="sub-sheet-sub" style={{ marginTop: 10 }}>
                1. Touchez le bouton <strong>Partager</strong> dans la barre Safari.
                <br />
                2. Faites défiler puis sélectionnez <strong>Sur l&apos;écran d&apos;accueil</strong>.
              </p>
            </div>
          </div>
        )}
      </>
    )
  }

  return null
}

export function OfflineIndicator() {
  const [isOnline, setIsOnline] = useState(true)

  useEffect(() => {
    setIsOnline(navigator.onLine)
    const handleOnline = () => setIsOnline(true)
    const handleOffline = () => setIsOnline(false)

    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)

    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
    }
  }, [])

  if (isOnline) return null

  return (
    <div className="pwa-offline-banner" role="status" aria-live="polite">
      <WifiOff size={14} aria-hidden="true" />
      <span>Mode hors ligne — Données locales actives</span>
    </div>
  )
}
