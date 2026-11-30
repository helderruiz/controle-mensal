import React, { useEffect, useState } from 'react';
import walletIcon from '../img/icone controle financeiro.png';

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{
    outcome: 'accepted' | 'dismissed';
    platform: string;
  }>;
  prompt(): Promise<void>;
}

declare global {
  interface Window {
    deferredPwaPrompt?: BeforeInstallPromptEvent | null;
  }
}

const DISMISS_KEY = 'cm_pwa_install_dismissed_until';
const DISMISS_DAYS = 3; // Não incomodar por 3 dias se fechar

export const PWAInstallModal: React.FC = () => {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [isInstalled, setIsInstalled] = useState(false);
  const [showManualGuide, setShowManualGuide] = useState(false);

  useEffect(() => {
    // 1. Checa se já está rodando como aplicativo instalado (Standalone / PWA)
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as any).standalone === true ||
      document.referrer.includes('android-app://');

    // 2. Checa se está dentro do APK Kodular
    const isKodular = !!((window as any).Kodular || (window as any).AppInventor);

    if (isStandalone || isKodular) {
      setIsInstalled(true);
      return;
    }

    // 3. Checa se o usuário pediu para não exibir recentemente
    const dismissedUntil = localStorage.getItem(DISMISS_KEY);
    if (dismissedUntil && Number(dismissedUntil) > Date.now()) {
      return;
    }

    // 4. Se já havia um evento capturado globalmente antes da montagem
    if (window.deferredPwaPrompt) {
      setDeferredPrompt(window.deferredPwaPrompt);
      // Pequeno delay suave para não saltar na cara do usuário no exato milissegundo de carregamento
      const timer = setTimeout(() => setIsOpen(true), 1500);
      return () => clearTimeout(timer);
    }

    // 5. Escuta o evento oficial do Chrome/Android 'beforeinstallprompt'
    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      const promptEvent = e as BeforeInstallPromptEvent;
      window.deferredPwaPrompt = promptEvent;
      setDeferredPrompt(promptEvent);

      // Espera 1.5s após a página carregar para exibir
      setTimeout(() => {
        const stillDismissed = localStorage.getItem(DISMISS_KEY);
        if (!stillDismissed || Number(stillDismissed) <= Date.now()) {
          setIsOpen(true);
        }
      }, 1500);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);

    // Escuta evento de instalação concluída
    const handleAppInstalled = () => {
      setIsInstalled(true);
      setIsOpen(false);
      window.deferredPwaPrompt = null;
    };
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const handleInstallClick = async () => {
    if (!deferredPrompt) {
      // Se o navegador não disparou o evento nativo (ex: Firefox ou navegadores que exigem menu manual)
      setShowManualGuide(true);
      return;
    }

    try {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        setIsOpen(false);
        setIsInstalled(true);
      } else {
        // Usuário cancelou no diálogo nativo do Chrome
        handleDismiss();
      }
      setDeferredPrompt(null);
      window.deferredPwaPrompt = null;
    } catch {
      setShowManualGuide(true);
    }
  };

  const handleDismiss = () => {
    // Guarda data de expiração para não incomodar pelos próximos 3 dias
    const expireTime = Date.now() + DISMISS_DAYS * 24 * 60 * 60 * 1000;
    localStorage.setItem(DISMISS_KEY, String(expireTime));
    setIsOpen(false);
  };

  if (isInstalled || !isOpen) {
    return null;
  }

  return (
    <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-[9999] flex items-end sm:items-center justify-center p-3 sm:p-4 animate-in fade-in duration-200">
      <div className="bg-[#0b1329] border border-blue-500/30 w-full max-w-sm rounded-[32px] p-6 shadow-2xl relative text-center space-y-4 animate-in slide-in-from-bottom-6 duration-300">
        {/* Botão fechar discreto no canto */}
        <button
          type="button"
          onClick={handleDismiss}
          className="absolute top-4 right-4 w-8 h-8 rounded-full bg-white/10 flex items-center justify-center text-slate-400 hover:text-white transition-colors"
          aria-label="Fechar"
        >
          <span className="material-symbols-outlined text-lg">close</span>
        </button>

        {/* Ícone com Efeito Luminoso */}
        <div className="relative mx-auto w-20 h-20 mb-2">
          <div className="absolute inset-0 bg-primary/30 rounded-[28px] blur-xl animate-pulse"></div>
          <div className="relative w-20 h-20 bg-white rounded-[26px] p-1.5 shadow-xl border border-white/20 flex items-center justify-center overflow-hidden">
            <img
              src={walletIcon}
              alt="Ícone Controle Mensal"
              className="w-full h-full object-contain"
            />
          </div>
          <div className="absolute -bottom-1 -right-1 w-7 h-7 rounded-full bg-emerald-500 text-white flex items-center justify-center shadow-md">
            <span className="material-symbols-outlined text-base">download</span>
          </div>
        </div>

        {/* Título e Chamada */}
        <div>
          <span className="inline-block px-3 py-1 rounded-full bg-primary/10 border border-primary/30 text-primary text-[10px] font-bold uppercase tracking-wider mb-2">
            Aplicativo Oficial
          </span>
          <h3 className="text-xl font-bold text-white tracking-tight font-display">
            Instalar o Controle Mensal?
          </h3>
          <p className="text-xs text-slate-300 mt-1 leading-relaxed">
            Adicione o aplicativo à tela inicial do seu celular para acessar com 1 clique e em tela cheia!
          </p>
        </div>

        {/* Benefícios rápidos */}
        <div className="bg-white/5 border border-white/5 rounded-2xl p-3 text-left space-y-2">
          <div className="flex items-center gap-2.5 text-xs text-slate-200 font-medium">
            <span className="material-symbols-outlined text-emerald-400 text-base">check_circle</span>
            <span>Abre instantâneo, sem barra de navegador</span>
          </div>
          <div className="flex items-center gap-2.5 text-xs text-slate-200 font-medium">
            <span className="material-symbols-outlined text-emerald-400 text-base">check_circle</span>
            <span>Acesso rápido direto pelo ícone no celular</span>
          </div>
          <div className="flex items-center gap-2.5 text-xs text-slate-200 font-medium">
            <span className="material-symbols-outlined text-emerald-400 text-base">check_circle</span>
            <span>Super leve, não ocupa memória</span>
          </div>
        </div>

        {/* Orientação Manual se necessário */}
        {showManualGuide && (
          <div className="bg-amber-500/10 border border-amber-500/30 rounded-2xl p-3 text-left">
            <p className="text-[11px] text-amber-200 leading-relaxed">
              👉 Para instalar agora: toque no <strong>menu de 3 pontinhos (⋮)</strong> do Chrome no topo da tela e selecione <strong>&quot;Instalar aplicativo&quot;</strong> ou <strong>&quot;Adicionar à tela inicial&quot;</strong>.
            </p>
          </div>
        )}

        {/* Ações */}
        <div className="pt-2 space-y-2">
          <button
            type="button"
            onClick={handleInstallClick}
            className="w-full py-3.5 px-4 rounded-2xl ios-gradient text-white font-bold text-sm shadow-lg shadow-blue-600/30 active:scale-[0.98] transition-all flex items-center justify-center gap-2"
          >
            <span className="material-symbols-outlined text-lg">install_mobile</span>
            Instalar Aplicativo
          </button>

          <button
            type="button"
            onClick={handleDismiss}
            className="w-full py-2.5 text-xs font-semibold text-slate-400 hover:text-white transition-colors"
          >
            Agora não, depois
          </button>
        </div>
      </div>
    </div>
  );
};

export default PWAInstallModal;
