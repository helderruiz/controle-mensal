
import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Session } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { isUserAdmin } from '../lib/adminService';
import ReferralCard from '../components/ReferralCard';
import WhatsAppContactEditor from '../components/WhatsAppContactEditor';
import {
  DashboardPreferences,
  DEFAULT_DASHBOARD_PREFERENCES,
  getDashboardPreferences,
  saveDashboardPreferences,
} from '../lib/dashboardPreferences';
import {
  getPrivacyLockSettings,
  savePrivacyLockSettings,
  isBiometricsSupported,
  registerBiometricCredential,
  PrivacyLockSettings,
} from '../lib/privacyLock';

interface ProfileProps {
  session: Session;
}

const Profile: React.FC<ProfileProps> = ({ session }) => {
  const user = session.user;
  const location = useLocation();
  const contactCardRef = useRef<HTMLDivElement>(null);
  const [phone, setPhone] = useState<string | null>(null);
  const [contactLoaded, setContactLoaded] = useState(false);
  const [marketingConsent, setMarketingConsent] = useState(false);
  const [editingContact, setEditingContact] = useState(false);
  const [highlightContact, setHighlightContact] = useState(false);
  const [dashboardPreferences, setDashboardPreferences] = useState(DEFAULT_DASHBOARD_PREFERENCES);
  const [savingDashboardPreferences, setSavingDashboardPreferences] = useState(false);
  const [privacySettings, setPrivacySettings] = useState<PrivacyLockSettings>(() => getPrivacyLockSettings());
  const [biometricsAvailable, setBiometricsAvailable] = useState(false);
  const [showPinSetup, setShowPinSetup] = useState(false);
  const [newPin, setNewPin] = useState('');
  const [showNewPulse] = useState(() => !localStorage.getItem('cm_seen_privacy_v1'));

  useEffect(() => {
    void isBiometricsSupported().then(setBiometricsAvailable);
    try {
      localStorage.setItem('cm_seen_privacy_v1', 'true');
    } catch {}
  }, []);
  const fullName = user.user_metadata?.full_name || 'Usuário';
  const email = user.email || '';

  useEffect(() => {
    let active = true;
    void supabase
      .from('profiles')
      .select('phone, whatsapp_marketing_consent')
      .eq('id', user.id)
      .maybeSingle()
      .then(({ data }) => {
        if (active) {
          setPhone(data?.phone || null);
          setMarketingConsent(Boolean(data?.whatsapp_marketing_consent));
          setContactLoaded(true);
        }
      });
    return () => { active = false; };
  }, [user.id]);

  useEffect(() => {
    let active = true;
    void getDashboardPreferences(user.id)
      .then(preferences => { if (active) setDashboardPreferences(preferences); })
      .catch(error => console.error('Não foi possível carregar as preferências do painel:', error));
    return () => { active = false; };
  }, [user.id]);

  const handleDashboardPreferenceChange = async (key: keyof DashboardPreferences, value: boolean) => {
    const previous = dashboardPreferences;
    const updated = { ...previous, [key]: value };
    setDashboardPreferences(updated);
    setSavingDashboardPreferences(true);
    try {
      await saveDashboardPreferences(user.id, updated);
    } catch (error) {
      console.error('Não foi possível salvar as preferências do painel:', error);
      setDashboardPreferences(previous);
      window.alert('Não foi possível salvar essa preferência. Verifique sua conexão e tente novamente.');
    } finally {
      setSavingDashboardPreferences(false);
    }
  };

  useEffect(() => {
    const routeState = location.state as { highlightWhatsAppContact?: boolean } | null;
    if (!contactLoaded || phone || !routeState?.highlightWhatsAppContact) return;

    setHighlightContact(true);
    window.requestAnimationFrame(() => {
      contactCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
    const timeout = window.setTimeout(() => setHighlightContact(false), 6500);
    return () => window.clearTimeout(timeout);
  }, [contactLoaded, location.state, phone]);

  const handleContactSaved = (savedPhone: string | null, consent: boolean) => {
    setPhone(savedPhone);
    setMarketingConsent(consent);
    setEditingContact(false);
    setHighlightContact(false);
    window.dispatchEvent(new CustomEvent('whatsapp-contact-updated', { detail: { phone: savedPhone } }));
  };
  const initials = fullName
    .split(' ')
    .slice(0, 2)
    .map((n: string) => n[0])
    .join('')
    .toUpperCase();

  const handleLogout = async () => {
    await supabase.auth.signOut();
    // onAuthStateChange no App.tsx redireciona automaticamente
  };

  const isStandalone =
    typeof window !== 'undefined' &&
    (window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as any).standalone === true ||
      window.location.search.includes('source=pwa') ||
      localStorage.getItem('cm_pwa_installed') === 'true' ||
      !!((window as any).Kodular || (window as any).AppInventor));

  const handleTriggerInstall = async () => {
    if (window.deferredPwaPrompt) {
      try {
        await window.deferredPwaPrompt.prompt();
        await window.deferredPwaPrompt.userChoice;
      } catch {}
    } else {
      const isIos = /iPhone|iPad|iPod/i.test(navigator.userAgent);
      if (isIos) {
        alert('No iPhone: toque no ícone de Compartilhar (no rodapé do Safari) e depois em "Adicionar à Tela de Início".');
      } else {
        alert('Para instalar: toque no menu de 3 pontinhos (⋮) do seu navegador e selecione "Instalar aplicativo" ou "Adicionar à tela inicial".');
      }
    }
  };

  const dashboardOptions: Array<{ key: keyof DashboardPreferences; title: string; description: string }> = [
    { key: 'browserAccess', title: 'Acesso pelo navegador', description: 'Aviso para acessar pelo computador ou navegador' },
    { key: 'dailyStreak', title: 'Sequência diária', description: 'Lembrete de atividade e lançamentos do dia' },
    { key: 'spendingInsight', title: 'Comparação de gastos', description: 'Comparativo com os gastos do mês anterior' },
    { key: 'monthlyGoal', title: 'Meta mensal', description: 'Card de acompanhamento da meta de economia' },
  ];

  return (
    <div className="pb-24">
      <div className="ios-gradient px-6 pb-12 pt-16 flex flex-col items-center text-center rounded-b-[40px]">
        <div className="relative mb-6">
          {/* Avatar com iniciais */}
          <div className="w-28 h-28 rounded-full border-4 border-white/20 overflow-hidden bg-white/20 shadow-xl flex items-center justify-center">
            <span className="text-white text-4xl font-black">{initials}</span>
          </div>
        </div>
        <h2 className="text-2xl font-bold text-white mb-1 font-display">{fullName}</h2>
        <p className="text-white/70 text-sm font-medium">{email}</p>
      </div>

      <div className="flex-1 px-4 mt-8 space-y-4">
        {/* Card de Informações */}
        <div className="bg-white dark:bg-slate-800 rounded-3xl overflow-hidden shadow-sm border border-slate-100 dark:border-white/5">
          <div className="px-6 py-4 border-b border-slate-100 dark:border-white/5">
            <p className="text-[11px] font-bold text-slate-600 dark:text-slate-300 uppercase tracking-widest">Conta</p>
          </div>
          <div className="px-6 py-4 flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-100 dark:bg-blue-900/20 flex items-center justify-center">
              <span className="material-symbols-outlined text-primary text-lg">mail</span>
            </div>
            <div>
              <p className="text-[11px] text-slate-600 dark:text-slate-300 font-medium uppercase tracking-wider">E-mail</p>
              <p className="text-sm font-bold text-slate-700 dark:text-slate-200">{email}</p>
            </div>
          </div>
        </div>

        <section className="rounded-3xl border border-slate-100 bg-white p-5 shadow-sm dark:border-white/5 dark:bg-slate-800">
          <h3 className={`text-sm font-bold text-slate-800 dark:text-white ${showNewPulse ? 'animate-pulse text-primary dark:text-blue-400' : ''}`}>Personalizar painel</h3>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Escolha quais cards aparecem no seu painel. Essas opções acompanham sua conta em outros aparelhos.</p>
          <div className="mt-4 divide-y divide-slate-100 dark:divide-white/5">
            {dashboardOptions.map(option => (
              <label key={option.key} className="flex cursor-pointer items-center justify-between gap-4 py-3 first:pt-0 last:pb-0">
                <span>
                  <span className="block text-sm font-semibold text-slate-700 dark:text-slate-200">{option.title}</span>
                  <span className="mt-0.5 block text-xs text-slate-500 dark:text-slate-400">{option.description}</span>
                </span>
                <input
                  type="checkbox"
                  checked={dashboardPreferences[option.key]}
                  disabled={savingDashboardPreferences}
                  onChange={event => { void handleDashboardPreferenceChange(option.key, event.target.checked); }}
                  className="h-5 w-5 shrink-0 accent-blue-600"
                />
              </label>
            ))}
          </div>
        </section>

        <div
          ref={contactCardRef}
          className={`relative bg-white dark:bg-slate-800 rounded-3xl p-5 shadow-sm border border-slate-100 dark:border-white/5 transition-all ${highlightContact ? 'ring-2 ring-blue-400 shadow-xl shadow-blue-500/20 animate-pulse' : ''}`}
        >
          {highlightContact && !phone && !editingContact && (
            <span className="absolute -top-3 right-4 rounded-full bg-blue-600 px-3 py-1 text-[11px] font-bold text-white shadow-lg animate-bounce">
              Atualize aqui
            </span>
          )}
          {editingContact ? (
            <>
              <h3 className="text-sm font-bold text-slate-800 dark:text-white mb-3">Atualizar cadastro</h3>
              <WhatsAppContactEditor
                onCancel={() => setEditingContact(false)}
                onSaved={handleContactSaved}
              />
            </>
          ) : (
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-slate-800 dark:text-white">Telefone / WhatsApp</h3>
                {phone ? (
                  <>
                    <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">{phone}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      {marketingConsent ? 'Autorização para uma oferta promocional relacionada à assinatura ativa.' : 'Sem autorização para receber ofertas.'}
                    </p>
                  </>
                ) : (
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">Complete seu cadastro para adicionar um telefone.</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setEditingContact(true)}
                className="shrink-0 rounded-xl bg-blue-500/10 px-3 py-2 text-xs font-bold text-primary hover:bg-blue-500/15 dark:text-blue-300"
              >
                {phone ? 'Editar' : 'Atualizar cadastro'}
              </button>
            </div>
          )}
        </div>

        {/* Card de Instalar Aplicativo (quando acessado via navegador web) */}
        {!isStandalone && (
          <div className="bg-white dark:bg-slate-800 rounded-3xl overflow-hidden shadow-sm border border-slate-100 dark:border-white/5 p-4">
            <button
              type="button"
              onClick={handleTriggerInstall}
              className="w-full flex items-center justify-between p-3.5 rounded-2xl bg-gradient-to-r from-blue-500/10 to-indigo-500/10 border border-blue-500/20 text-primary dark:text-blue-400 hover:from-blue-500/20 hover:to-indigo-500/20 active:scale-[0.98] transition-all group"
            >
              <div className="flex items-center gap-3.5">
                <div className="w-11 h-11 rounded-xl bg-primary text-white flex items-center justify-center shrink-0 shadow-md shadow-blue-500/30">
                  <span className="material-symbols-outlined text-xl">install_mobile</span>
                </div>
                <div className="text-left">
                  <span className="text-sm font-bold text-slate-800 dark:text-white block">Instalar Aplicativo</span>
                  <span className="text-xs text-slate-500 dark:text-slate-400">Adicionar à tela inicial do celular</span>
                </div>
              </div>
              <span className="material-symbols-outlined text-primary group-hover:translate-x-1 transition-transform">download</span>
            </button>
          </div>
        )}

        {/* Card do Programa de Indicação */}
        <ReferralCard user={user} />

        {/* Card de Acesso ao Painel Admin (Visível apenas para Helder / Administrador) */}
        {isUserAdmin(user) && (
          <div className="bg-[#0c142b] border border-amber-500/30 rounded-3xl overflow-hidden shadow-lg p-5">
            <Link
              to="/admin/dashboard"
              className="w-full flex items-center justify-between p-4 rounded-2xl bg-amber-500/10 text-amber-400 hover:bg-amber-500/20 active:scale-[0.98] transition-all group"
            >
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 rounded-xl bg-amber-500/20 flex items-center justify-center">
                  <span className="material-symbols-outlined font-bold text-amber-400 text-2xl">shield</span>
                </div>
                <div>
                  <span className="text-base font-bold text-white block">Painel Administrativo</span>
                  <span className="text-xs text-amber-300/80">Gerenciar usuários, métricas e assinaturas</span>
                </div>
              </div>
              <span className="material-symbols-outlined text-amber-400 group-hover:translate-x-1 transition-transform">chevron_right</span>
            </Link>
          </div>
        )}

        {/* Segurança e Privacidade (PIN / Biometria) */}
        <div className="bg-white dark:bg-slate-800 rounded-3xl overflow-hidden shadow-sm border border-slate-100 dark:border-white/5 p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-blue-500/10 flex items-center justify-center text-blue-500">
                <span className="material-symbols-outlined">lock</span>
              </div>
              <div>
                <h3 className={`text-sm font-bold text-slate-800 dark:text-white ${showNewPulse ? 'animate-pulse text-primary dark:text-blue-400' : ''}`}>Bloqueio de Privacidade</h3>
                <p className="text-[11px] text-slate-400">Exigir PIN{biometricsAvailable ? ' ou Biometria' : ''} ao abrir o app</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                if (privacySettings.enabled) {
                  const updated: PrivacyLockSettings = { ...privacySettings, enabled: false };
                  setPrivacySettings(updated);
                  savePrivacyLockSettings(updated);
                  setShowPinSetup(false);
                } else {
                  setNewPin('');
                  setShowPinSetup(true);
                }
              }}
              className={`w-12 h-7 rounded-full transition-colors p-1 flex items-center ${
                privacySettings.enabled ? 'bg-blue-600 justify-end' : 'bg-slate-300 dark:bg-slate-700 justify-start'
              }`}
            >
              <span className="w-5 h-5 rounded-full bg-white shadow-sm" />
            </button>
          </div>

          {showPinSetup && !privacySettings.enabled && (
            <div className="bg-slate-50 dark:bg-slate-900/50 rounded-2xl p-4 space-y-3 border border-slate-200 dark:border-slate-700">
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                Crie um PIN de 4 dígitos para proteger seu app:
              </p>
              <div className="flex items-center gap-2">
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={4}
                  value={newPin}
                  onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  placeholder="Ex: 1234"
                  className="min-w-0 flex-1 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2.5 text-sm font-bold tracking-widest text-center dark:text-white focus:outline-none focus:border-blue-500"
                />
                <button
                  type="button"
                  disabled={newPin.length !== 4}
                  onClick={async () => {
                    let credId: string | undefined;
                    let useBio = false;
                    if (biometricsAvailable && user.email) {
                      const registered = await registerBiometricCredential(user.email);
                      if (registered) {
                        credId = registered;
                        useBio = true;
                      }
                    }
                    const updated: PrivacyLockSettings = {
                      enabled: true,
                      pin: newPin,
                      useBiometrics: useBio,
                      credentialId: credId,
                    };
                    setPrivacySettings(updated);
                    savePrivacyLockSettings(updated);
                    setShowPinSetup(false);
                  }}
                  className="shrink-0 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white text-xs font-bold transition"
                >
                  Ativar
                </button>
              </div>
            </div>
          )}

          {privacySettings.enabled && biometricsAvailable && (
            <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-white/5">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 flex items-center gap-2">
                <span className="material-symbols-outlined text-base text-blue-500">fingerprint</span>
                Usar Digital / FaceID
              </span>
              <button
                type="button"
                onClick={async () => {
                  if (privacySettings.useBiometrics) {
                    const updated = { ...privacySettings, useBiometrics: false };
                    setPrivacySettings(updated);
                    savePrivacyLockSettings(updated);
                  } else if (user.email) {
                    const credId = privacySettings.credentialId || (await registerBiometricCredential(user.email));
                    if (credId) {
                      const updated = { ...privacySettings, useBiometrics: true, credentialId: credId };
                      setPrivacySettings(updated);
                      savePrivacyLockSettings(updated);
                    }
                  }
                }}
                className={`w-11 h-6 rounded-full transition-colors p-0.5 flex items-center ${
                  privacySettings.useBiometrics ? 'bg-emerald-500 justify-end' : 'bg-slate-300 dark:bg-slate-700 justify-start'
                }`}
              >
                <span className="w-5 h-5 rounded-full bg-white shadow-sm" />
              </button>
            </div>
          )}
        </div>

        {/* Botão de logout */}
        <div className="bg-white dark:bg-slate-800 rounded-3xl overflow-hidden shadow-sm border border-slate-100 dark:border-white/5 p-6">
          <button
            onClick={handleLogout}
            className="w-full flex items-center justify-between p-4 rounded-2xl bg-rose-50 dark:bg-rose-900/10 text-rose-500 active:scale-[0.98] transition-all group"
          >
            <div className="flex items-center gap-4">
              <div className="w-12 h-12 rounded-xl bg-rose-100 dark:bg-rose-900/20 flex items-center justify-center">
                <span className="material-symbols-outlined font-bold">logout</span>
              </div>
              <span className="text-lg font-bold">Sair da Conta</span>
            </div>
            <span className="material-symbols-outlined text-rose-300">chevron_right</span>
          </button>

          <p className="text-center text-slate-400 text-[10px] mt-8 uppercase font-bold tracking-widest">
            Versão 4.0 • Feito por VirtualZ - Dev. Helder
          </p>
          <div className="mt-2 text-center">
            <a 
              href="politic_privacity.html" 
              className="text-[10px] text-primary hover:underline font-bold uppercase tracking-widest"
            >
              Política de Privacidade
            </a>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Profile;
