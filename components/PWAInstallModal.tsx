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
const INSTALLED_KEY = 'cm_pwa_installed';
const DISMISS_DAYS = 2; // Lembra a cada 2 dias se o usuário fechar

export const PWAInstallModal: React.FC = () => {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [isInstalled, setIsInstalled] = useState(false);
  const [deviceType, setDeviceType] = useState<'ios' | 'android' | 'other'>('android');
  const [isIncognitoLikely, setIsIncognitoLikely] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    // 1. Checa se já está rodando como aplicativo instalado (Standalone / PWA)
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as any).standalone === true ||
      window.location.search.includes('source=pwa') ||
      document.referrer.includes('android-app://');

    // 2. Checa se está dentro do APK Kodular
    const isKodular = !!((window as any).Kodular || (window as any).AppInventor);

    // 3. Checa se já foi registrado que o usuário instalou o PWA
    const alreadyInstalled = localStorage.getItem(INSTALLED_KEY) === 'true';

    if (isStandalone || isKodular || alreadyInstalled) {
      setIsInstalled(true);
      try {
        localStorage.setItem(INSTALLED_KEY, 'true');
      } catch {}
      return;
    }

    // 3. Detectar Sistema Operacional
    const ua = window.navigator.userAgent || '';
    const isIosDevice = /iPhone|iPad|iPod/i.test(ua);
    const isAndroidDevice = /Android/i.test(ua);

    if (isIosDevice) {
      setDeviceType('ios');
    } else if (isAndroidDevice) {
      setDeviceType('android');
    } else {
      setDeviceType('other');
    }

    // 4. Checa se foi fechado recentemente pelo usuário (em abas normais)
    // Em abas anônimas, o localStorage é limpo ao abrir nova sessão
    const dismissedUntil = localStorage.getItem(DISMISS_KEY);
    if (dismissedUntil && Number(dismissedUntil) > Date.now()) {
      return;
    }

    // 5. Se já havia evento global capturado antes da montagem
    if (window.deferredPwaPrompt) {
      setDeferredPrompt(window.deferredPwaPrompt);
    }

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      const promptEvent = e as BeforeInstallPromptEvent;
      window.deferredPwaPrompt = promptEvent;
      setDeferredPrompt(promptEvent);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setIsOpen(false);
      try {
        localStorage.setItem(INSTALLED_KEY, 'true');
      } catch {}
      window.deferredPwaPrompt = null;
    };
    window.addEventListener('appinstalled', handleAppInstalled);

    // 6. DISPARO GARANTIDO (Android, iOS e Guia Anônima)
    // Mesmo se o navegador não emitir beforeinstallprompt (como no iOS ou em guia anônima),
    // o modal surge após 1.5s de navegação!
    const timer = setTimeout(() => {
      // Se após 1.5s no Android não houve evento beforeinstallprompt, provavelmente é guia anônima ou navegador sem suporte nativo
      if (!isIosDevice && !window.deferredPwaPrompt) {
        setIsIncognitoLikely(true);
      }
      setIsOpen(true);
    }, 1500);

    return () => {
      clearTimeout(timer);
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const handleInstallClick = async () => {
    // Se temos o evento nativo do Chrome
    if (deferredPrompt) {
      try {
        await deferredPrompt.prompt();
        const choice = await deferredPrompt.userChoice;
        if (choice.outcome === 'accepted') {
          setIsOpen(false);
          setIsInstalled(true);
          try {
            localStorage.setItem(INSTALLED_KEY, 'true');
          } catch {}
        } else {
          handleDismiss();
        }
        setDeferredPrompt(null);
        window.deferredPwaPrompt = null;
      } catch {
        setIsIncognitoLikely(true);
      }
      return;
    }

    // Se estiver em guia anônima ou navegador sem prompt automático
    setIsIncognitoLikely(true);
  };

  const handleCopyLink = () => {
    const cleanUrl = window.location.origin + window.location.pathname;
    navigator.clipboard.writeText(cleanUrl).then(() => {
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 3000);
    });
  };

  const handleDismiss = () => {
    const expireTime = Date.now() + DISMISS_DAYS * 24 * 60 * 60 * 1000;
    try {
      localStorage.setItem(DISMISS_KEY, String(expireTime));
    } catch {}
    setIsOpen(false);
  };

  if (isInstalled || !isOpen) {
    return null;
  }

  return (
    <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-[9999] flex items-end sm:items-center justify-center p-3 sm:p-4 animate-in fade-in duration-200">
      <div className="bg-[#0b1329] border border-blue-500/30 w-full max-w-sm rounded-[32px] p-6 shadow-2xl relative text-center space-y-4 animate-in slide-in-from-bottom-6 duration-300">
        {/* Botão fechar */}
        <button
          type="button"
          onClick={handleDismiss}
          className="absolute top-4 right-4 w-8 h-8 rounded-full bg-white/10 flex items-center justify-center text-slate-400 hover:text-white transition-colors"
          aria-label="Fechar"
        >
          <span className="material-symbols-outlined text-lg">close</span>
        </button>

        {/* Ícone com Efeito Luminoso */}
        <div className="relative mx-auto w-20 h-20 mb-1">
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
          <span className="inline-block px-3 py-0.5 rounded-full bg-primary/10 border border-primary/30 text-primary text-[10px] font-bold uppercase tracking-wider mb-2">
            Aplicativo Oficial
          </span>
          <h3 className="text-xl font-bold text-white tracking-tight font-display">
            Instalar o Controle Mensal?
          </h3>
          <p className="text-xs text-slate-300 mt-1 leading-relaxed">
            Tenha acesso rápido direto da tela inicial do seu celular, com tela cheia e sem abrir o navegador!
          </p>
        </div>

        {/* MODO iOS (iPhone / iPad) */}
        {deviceType === 'ios' ? (
          <div className="bg-white/5 border border-white/10 rounded-2xl p-4 text-left space-y-3">
            <p className="text-xs font-bold text-amber-300 flex items-center gap-1.5">
              <span className="material-symbols-outlined text-base">phone_iphone</span>
              Como adicionar à tela inicial do iPhone:
            </p>
            <p className="text-xs text-slate-200 leading-relaxed">
              No iPhone, não é só tocar em “Instalar”: abra este link no <strong>Safari</strong> e siga os passos abaixo.
            </p>
            <ol className="text-xs text-slate-200 space-y-2 list-decimal list-inside leading-relaxed">
              <li>
                No Safari, toque em <strong>Compartilhar</strong> (ícone <span className="material-symbols-outlined text-sm align-middle text-primary">ios_share</span>).
              </li>
              <li>
                Role para baixo e selecione <strong>&quot;Adicionar à Tela de Início&quot;</strong> (<span className="material-symbols-outlined text-sm align-middle">add_box</span>).
              </li>
              <li>Toque em <strong>Adicionar</strong> no topo direito.</li>
            </ol>
          </div>
        ) : (
          /* MODO ANDROID / CHROME */
          <div className="space-y-3">
            {/* Benefícios rápidos */}
            <div className="bg-white/5 border border-white/5 rounded-2xl p-3 text-left space-y-2">
              <div className="flex items-center gap-2.5 text-xs text-slate-200 font-medium">
                <span className="material-symbols-outlined text-emerald-400 text-base">check_circle</span>
                <span>Abre instantâneo, sem barra de navegador</span>
              </div>
              <div className="flex items-center gap-2.5 text-xs text-slate-200 font-medium">
                <span className="material-symbols-outlined text-emerald-400 text-base">check_circle</span>
                <span>Acesso com 1 toque no ícone do celular</span>
              </div>
              <div className="flex items-center gap-2.5 text-xs text-slate-200 font-medium">
                <span className="material-symbols-outlined text-emerald-400 text-base">check_circle</span>
                <span>Super leve, quase não ocupa memória</span>
              </div>
            </div>

            {/* Aviso especial para Guia Anônima ou quando o Chrome bloqueia prompt automático */}
            {isIncognitoLikely && !deferredPrompt && (
              <div className="bg-amber-500/10 border border-amber-500/30 rounded-2xl p-3.5 text-left space-y-2">
                <p className="text-xs font-bold text-amber-300 flex items-center gap-1.5">
                  <span className="material-symbols-outlined text-base">visibility_off</span>
                  Atenção: Guia Anônima
                </p>
                <p className="text-[11px] text-slate-300 leading-relaxed">
                  O Chrome <strong>não permite criar atalhos na tela inicial em abas anônimas</strong> para proteger sua privacidade.
                </p>
                <p className="text-[11px] text-amber-200 font-medium">
                  👉 Para instalar o ícone no seu celular, <strong>abra em uma aba normal</strong> do navegador!
                </p>
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="w-full mt-1 py-2 px-3 rounded-xl bg-amber-500/20 text-amber-300 text-xs font-bold hover:bg-amber-500/30 transition-all flex items-center justify-center gap-1.5"
                >
                  <span className="material-symbols-outlined text-sm">
                    {copiedLink ? 'done' : 'content_copy'}
                  </span>
                  {copiedLink ? 'Link Copiado! Cole na aba normal' : 'Copiar Link para Aba Normal'}
                </button>
              </div>
            )}
          </div>
        )}

        {/* Ações */}
        <div className="pt-2 space-y-2">
          {deviceType === 'ios' ? (
            <button
              type="button"
              onClick={() => {
                try {
                  localStorage.setItem(INSTALLED_KEY, 'true');
                } catch {}
                setIsInstalled(true);
                setIsOpen(false);
              }}
              className="w-full py-3.5 px-4 rounded-2xl ios-gradient text-white font-bold text-sm shadow-lg shadow-blue-600/30 active:scale-[0.98] transition-all flex items-center justify-center gap-2"
            >
              <span className="material-symbols-outlined text-lg">check</span>
              Entendi, já adicionei
            </button>
          ) : (
            <button
              type="button"
              onClick={handleInstallClick}
              className="w-full py-3.5 px-4 rounded-2xl ios-gradient text-white font-bold text-sm shadow-lg shadow-blue-600/30 active:scale-[0.98] transition-all flex items-center justify-center gap-2"
            >
              <span className="material-symbols-outlined text-lg">install_mobile</span>
              {deferredPrompt ? 'Instalar Aplicativo Agora' : 'Instalar no Meu Celular'}
            </button>
          )}

          <button
            type="button"
            onClick={handleDismiss}
            className="w-full py-2 text-xs font-semibold text-slate-400 hover:text-white transition-colors"
          >
            Agora não, depois
          </button>
        </div>
      </div>
    </div>
  );
};

export default PWAInstallModal;
