
import React, { useState, useEffect } from 'react';
import { HashRouter, Routes, Route, Navigate } from 'react-router-dom';
import { Session } from '@supabase/supabase-js';
import { supabase } from './lib/supabase';
import Dashboard from './pages/Dashboard';
import Reports from './pages/Reports';
import Transactions from './pages/Transactions';
import Profile from './pages/Profile';
import TransactionDetails from './pages/TransactionDetails';
import Login from './pages/Login';
import Signup from './pages/Signup';
import Layout from './components/Layout';
import AdminDashboard from './pages/admin/AdminDashboard';
import AdminUsers from './pages/admin/AdminUsers';
import AdminSubscriptions from './pages/admin/AdminSubscriptions';
import AdminLogin from './pages/admin/AdminLogin';
import AdminGuard from './pages/admin/AdminGuard';
import SubscriptionBlockModal from './components/SubscriptionBlockModal';
import SubscriptionNoticeModal from './components/SubscriptionNoticeModal';
import WhatsNewModal from './components/WhatsNewModal';
import PaymentSuccessModal from './components/PaymentSuccessModal';
import PWAInstallModal from './components/PWAInstallModal';
import { recordAccessLog } from './lib/accessLogger';
import {
  checkUserMustBeBlocked,
  getSubscriptionConfig,
  getTrialDaysLeft,
  buildStripeCheckoutUrl,
  SubscriptionConfig,
} from './lib/subscriptionService';
import { Transaction, TransactionType, TransactionCategory } from './types';
import { getInstallmentGroupKey } from './utils';
import logo from './img/icone controle financeiro.png';

const INITIAL_TRANSACTIONS: Transaction[] = [];

const App: React.FC = () => {
  // null = ainda carregando, Session = logado, false = não logado
  const [session, setSession] = useState<Session | null | false>(null);

  // Controle de Bloqueio por Assinatura (Dia 01)
  const [mustBeBlocked, setMustBeBlocked] = useState(false);
  const [trialDaysLeft, setTrialDaysLeft] = useState<number | null>(null);
  const [dismissedTrialBanner, setDismissedTrialBanner] = useState(false);
  const [showNoticeModal, setShowNoticeModal] = useState(false);
  const [showWhatsNew, setShowWhatsNew] = useState(false);
  const [showPaymentSuccessModal, setShowPaymentSuccessModal] = useState(false);
  const [subConfig, setSubConfig] = useState<SubscriptionConfig>({
    blockActive: false,
    blockStartDate: '2026-12-01',
    stripePaymentLink: 'https://buy.stripe.com/6oUfZh0fccHVbCCgvt4Rq00',
    whatsappSupport: '5511999999999',
    monthlyPrice: 4.99,
  });

  const verifySubscriptionStatus = async (user?: any) => {
    const targetUser = user || (session ? (session as Session).user : null);
    if (!targetUser) {
      setMustBeBlocked(false);
      setShowNoticeModal(false);
      return;
    }
    let blocked: boolean;
    try {
      const status = await checkUserMustBeBlocked(targetUser);
      blocked = status;
      setMustBeBlocked(status);
      try {
        setSubConfig(await getSubscriptionConfig());
      } catch (configError) {
        console.error('Falha ao carregar configuraÃ§Ã£o de assinatura:', configError);
      }
    } catch (error) {
      // A temporary network failure while returning from WhatsApp must not
      // leave the WebView with an unhandled rejection or disturb its current route.
      console.error('Falha ao verificar status da assinatura:', error);
      return;
    }

    // Se o usuário não estiver bloqueado, checa os avisos amigáveis e dias de trial
    if (!blocked) {
      getTrialDaysLeft(targetUser)
        .then((days) => setTrialDaysLeft(days))
        .catch(() => setTrialDaysLeft(null));
      try {
        const seenNotice = localStorage.getItem(`cm_sub_notice_seen_${targetUser.id}`);
        if (!seenNotice) {
          setShowNoticeModal(true);
        } else {
          // Se já viu o aviso de cobrança (ou quando fechar), verifica se já viu o modal de novidades
          const seenWhatsNew = localStorage.getItem(`cm_whats_new_v42_${targetUser.id}`);
          if (!seenWhatsNew) {
            setShowWhatsNew(true);
          }
        }
      } catch {}
    }
  };

  const [transactions, setTransactions] = useState<Transaction[]>(() => {
    const saved = localStorage.getItem('transactions');
    return saved ? JSON.parse(saved) : INITIAL_TRANSACTIONS;
  });

  useEffect(() => {
    // Obter sessão inicial
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session ?? false);
      if (session?.user) {
        recordAccessLog(session.user);
        verifySubscriptionStatus(session.user);
      }
    });

    // Ouvir mudanças de autenticação (login, logout, refresh de token)
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session ?? false);
      if (session?.user) {
        recordAccessLog(session.user);
        verifySubscriptionStatus(session.user);
      } else {
        setMustBeBlocked(false);
      }
    });

    return () => subscription.unsubscribe();
  }, []);

  // Navegação por gesto (arrastar da borda esquerda para voltar)
  useEffect(() => {
    let startX = 0;
    let startY = 0;
    let tracking = false;

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      const touch = e.touches[0];
      if (touch.clientX <= 36) {
        startX = touch.clientX;
        startY = touch.clientY;
        tracking = true;
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (!tracking || e.changedTouches.length !== 1) return;
      tracking = false;
      const touch = e.changedTouches[0];
      const deltaX = touch.clientX - startX;
      const deltaY = Math.abs(touch.clientY - startY);

      if (deltaX > 70 && deltaY < 60) {
        const hash = window.location.hash || '#/';
        if (hash !== '#/' && hash !== '#/login' && hash !== '#/signup') {
          window.history.back();
        }
      }
    };

    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchend', onTouchEnd, { passive: true });
    return () => {
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchend', onTouchEnd);
    };
  }, []);

  // O retorno do Stripe só confirma que o checkout terminou. A liberação deve
  // vir de uma confirmação confiável do servidor (webhook), nunca do navegador.
  useEffect(() => {
    if (!session || !session.user) return;

    const currentUrl = new URL(window.location.href);
    const hashQuery = currentUrl.hash.includes('?')
      ? new URLSearchParams(currentUrl.hash.slice(currentUrl.hash.indexOf('?') + 1))
      : new URLSearchParams();
    const paymentStatus = currentUrl.searchParams.get('payment') || hashQuery.get('payment');
    if (paymentStatus !== 'success') return;

    void (async () => {
      await verifySubscriptionStatus(session.user);
      currentUrl.searchParams.delete('payment');
      if (currentUrl.hash.includes('?')) {
        const [route, query] = currentUrl.hash.split('?');
        const params = new URLSearchParams(query);
        params.delete('payment');
        currentUrl.hash = params.size ? `${route}?${params}` : route;
      }
      window.history.replaceState({}, document.title, currentUrl.toString());
      setShowPaymentSuccessModal(true);
    })();
  }, [session]);

  useEffect(() => {
    localStorage.setItem('transactions', JSON.stringify(transactions));
  }, [transactions]);

  const addTransactions = (newItems: Omit<Transaction, 'id'>[]) => {
    if (mustBeBlocked) return;
    const preparedItems = newItems.map(t => ({
      ...t,
      id: Math.random().toString(36).substr(2, 9)
    }));
    setTransactions(prev => [...preparedItems, ...prev]);
  };

  const deleteTransaction = (id: string, deleteSeries?: boolean) => {
    if (mustBeBlocked) return;
    if (deleteSeries) {
      // Encontrar o groupId da transação
      const target = transactions.find(t => t.id === id);
      const groupKey = target ? getInstallmentGroupKey(target) : undefined;
      if (groupKey) {
        // Deletar todas as parcelas, inclusive registros antigos sem groupId.
        setTransactions(prev => prev.filter(t => getInstallmentGroupKey(t) !== groupKey));
        return;
      }
    }
    // Deletar apenas esta
    setTransactions(prev => prev.filter(t => t.id !== id));
  };

  const updateTransaction = (id: string, updatedData: Omit<Transaction, 'id'>) => {
    if (mustBeBlocked) return;
    const target = transactions.find(t => t.id === id);
    const groupKey = target ? getInstallmentGroupKey(target) : undefined;

    setTransactions(prev => prev.map(transaction => {
      const belongsToSeries = groupKey && getInstallmentGroupKey(transaction) === groupKey;
      if (!belongsToSeries && transaction.id !== id) return transaction;

      // Em parcelamentos, preserva as particularidades de cada parcela:
      // data, número na descrição e identificador do grupo.
      if (belongsToSeries) {
        return {
          ...transaction,
          ...updatedData,
          id: transaction.id,
          date: transaction.date,
          description: transaction.description,
          installmentGroupId: transaction.installmentGroupId,
          installmentType: transaction.installmentType,
          installmentsCount: transaction.installmentsCount,
        };
      }

      return { ...updatedData, id: transaction.id };
    }));
  };

  // Revalida o bloqueio manual enquanto a sessÃ£o estiver aberta. Sem isso,
  // a verificaÃ§Ã£o feita no login fica desatualizada quando o admin bloqueia
  // uma conta que jÃ¡ estÃ¡ usando o aplicativo.
  useEffect(() => {
    if (!session || !session.user) return;

    const currentSession = session;
    const userId = currentSession.user.id;
    const channel = supabase
      .channel(`profile-status-${userId}`)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'profiles', filter: `id=eq.${userId}` },
        () => { void verifySubscriptionStatus(currentSession.user); }
      )
      .subscribe();

    // Realtime pode estar desabilitado; polling cobre esse caso e reconexÃµes.
    const interval = window.setInterval(() => {
      void verifySubscriptionStatus(currentSession.user);
    }, 15000);

    return () => {
      window.clearInterval(interval);
      void supabase.removeChannel(channel);
    };
  }, [session]);

  if (session === null) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-white dark:bg-slate-900">
        <div className="flex flex-col items-center gap-6">
          <img 
            src={logo} 
            alt="Logo Controle Financeiro" 
            className="w-32 h-32 animate-pulse" 
          />
          <p className="text-slate-400 text-sm font-medium animate-pulse">Carregando...</p>
        </div>
      </div>
    );
  }

  const isAuthenticated = session !== false;

  return (
    <>
      <HashRouter>
        <Routes>
          <Route path="/login" element={
            isAuthenticated ? <Navigate to="/" replace /> : <Login />
          } />
          <Route path="/signup" element={
            isAuthenticated ? <Navigate to="/" replace /> : <Signup />
          } />

          {/* Rotas Administrativas Seguras */}
          <Route path="/admin/login" element={<AdminLogin />} />
          <Route path="/admin" element={<Navigate to="/admin/dashboard" replace />} />
          <Route path="/admin/dashboard" element={<AdminGuard session={session}><AdminDashboard /></AdminGuard>} />
          <Route path="/admin/users" element={<AdminGuard session={session}><AdminUsers /></AdminGuard>} />
          <Route path="/admin/subscriptions" element={<AdminGuard session={session}><AdminSubscriptions /></AdminGuard>} />

          <Route element={isAuthenticated ? <Layout /> : <Navigate to="/login" replace />}>
            <Route index element={<Dashboard transactions={transactions} deleteTransaction={deleteTransaction} />} />
            <Route path="/reports" element={<Reports transactions={transactions} />} />
            <Route path="/transactions" element={<Transactions transactions={transactions} deleteTransaction={(id, deleteSeries) => deleteTransaction(id, deleteSeries)} />} />
            <Route path="/profile" element={<Profile session={session as Session} />} />
          </Route>

          <Route path="/transaction/new" element={
            isAuthenticated ? <TransactionDetails onSave={addTransactions} /> : <Navigate to="/login" replace />
          } />
          <Route path="/transaction/edit/:id" element={
            isAuthenticated ? <TransactionDetails onSave={(data) => updateTransaction(window.location.hash.split('/').pop() || '', data[0])} transactions={transactions} /> : <Navigate to="/login" replace />
          } />
        </Routes>
      </HashRouter>

      {/* Barra discreta de aviso nos últimos 5 dias de Trial */}
      {!mustBeBlocked && !dismissedTrialBanner && trialDaysLeft !== null && trialDaysLeft <= 5 && session && session.user && (
        <div className="fixed top-2 left-1/2 -translate-x-1/2 z-[90] w-[94%] max-w-xl bg-amber-500/95 backdrop-blur-md text-slate-950 px-3.5 py-2 rounded-xl shadow-lg flex items-center justify-between gap-2 text-xs font-semibold">
          <div className="flex items-center gap-2 min-w-0">
            <span className="material-symbols-outlined text-base shrink-0">schedule</span>
            <span className="truncate">
              Seu teste grátis termina em <strong>{trialDaysLeft} {trialDaysLeft === 1 ? 'dia' : 'dias'}</strong> — Assine por R$ 4,99/mês
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              onClick={() => {
                if (subConfig.stripePaymentLink) {
                  window.open(buildStripeCheckoutUrl(subConfig.stripePaymentLink, session.user), '_blank');
                }
              }}
              className="px-2.5 py-1 rounded-lg bg-slate-950 text-white text-[11px] font-bold hover:bg-slate-800 transition"
            >
              Assinar
            </button>
            <button
              onClick={() => setDismissedTrialBanner(true)}
              className="p-0.5 rounded-lg hover:bg-black/10 transition"
              title="Fechar aviso"
            >
              <span className="material-symbols-outlined text-sm">close</span>
            </button>
          </div>
        </div>
      )}

      {/* Pop-up de Bloqueio Seguro de Assinatura (Dia 01) */}
      {mustBeBlocked && session && session.user && (
        <SubscriptionBlockModal
          user={session.user}
          config={subConfig}
          transactionsCount={transactions.length}
          onRefreshStatus={() => verifySubscriptionStatus(session.user)}
        />
      )}

      {/* Aviso Prévio Amigável de Assinatura (Aparece 1 única vez para cada usuário não bloqueado) */}
      {!mustBeBlocked && showNoticeModal && session && session.user && (
        <SubscriptionNoticeModal
          user={session.user}
          onDismiss={() => {
            setShowNoticeModal(false);
            try {
              localStorage.setItem(`cm_sub_notice_seen_${session.user.id}`, 'true');
              // Ao fechar o aviso prévio, checa se precisa exibir as novidades
              const seenWhatsNew = localStorage.getItem(`cm_whats_new_v42_${session.user.id}`);
              if (!seenWhatsNew) {
                setShowWhatsNew(true);
              }
            } catch {}
          }}
        />
      )}

      {/* Pop-up de Novidades da Versão 4.2 (Aparece 1 única vez por usuário) */}
      {!mustBeBlocked && !showNoticeModal && showWhatsNew && session && session.user && (
        <WhatsNewModal
          isOpen={showWhatsNew}
          onClose={() => {
            setShowWhatsNew(false);
            try {
              localStorage.setItem(`cm_whats_new_v42_${session.user.id}`, 'true');
            } catch {}
          }}
        />
      )}
      {/* Modal Moderno de Confirmação de Pagamento */}
      {showPaymentSuccessModal && (
        <PaymentSuccessModal
          isOpen={showPaymentSuccessModal}
          onClose={() => {
            setShowPaymentSuccessModal(false);
            if (session?.user) {
              verifySubscriptionStatus(session.user);
            }
          }}
        />
      )}
      <PWAInstallModal />
    </>
  );
};

export default App;
