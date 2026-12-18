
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
import PaymentSuccessModal from './components/PaymentSuccessModal';
import PWAInstallModal from './components/PWAInstallModal';
import PrivacyLockModal from './components/PrivacyLockModal';
import { getPrivacyLockSettings } from './lib/privacyLock';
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
import { bootstrapTransactions, removeTransactions, saveTransactions } from './lib/transactionSync';
import logo from './img/icone controle financeiro.png';

const INITIAL_TRANSACTIONS: Transaction[] = [];

const App: React.FC = () => {
  // null = ainda carregando, Session = logado, false = não logado
  const [session, setSession] = useState<Session | null | false>(null);
  const [transactionsReady, setTransactionsReady] = useState(false);
  const [transactionsUserId, setTransactionsUserId] = useState<string | null>(null);
  const [transactionSyncError, setTransactionSyncError] = useState('');
  const [transactionSyncNotice, setTransactionSyncNotice] = useState(() =>
    new URLSearchParams(window.location.search).get('previewSyncPopup') === '1'
  );
  const [syncAttempt, setSyncAttempt] = useState(0);

  // Controle de Bloqueio por Assinatura (Dia 01)
  const [mustBeBlocked, setMustBeBlocked] = useState(false);
  const [isPrivacyUnlocked, setIsPrivacyUnlocked] = useState(() => !getPrivacyLockSettings().enabled);
  const [trialDaysLeft, setTrialDaysLeft] = useState<number | null>(null);
  const [dismissedTrialBanner, setDismissedTrialBanner] = useState(false);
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
        console.error('Falha ao carregar configuração de assinatura:', configError);
      }
    } catch (error) {
      // A temporary network failure while returning from WhatsApp must not
      // leave the WebView with an unhandled rejection or disturb its current route.
      console.error('Falha ao verificar status da assinatura:', error);
      return;
    }

    // Atualiza os dias restantes do trial para o banner discreto de assinatura.
    if (!blocked) {
      getTrialDaysLeft(targetUser)
        .then((days) => setTrialDaysLeft(days))
        .catch(() => setTrialDaysLeft(null));
    } else {
      setTrialDaysLeft(null);
    }
  };

  const [transactions, setTransactions] = useState<Transaction[]>(INITIAL_TRANSACTIONS);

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

  useEffect(() => {
    if (!session || !session.user) {
      setTransactionsReady(false);
      setTransactionsUserId(null);
      setTransactions([]);
      setTransactionSyncError('');
      return;
    }
    let cancelled = false;
    setTransactionsReady(false);
    setTransactionsUserId(null);
    setTransactionSyncError('');
    void bootstrapTransactions(session.user.id)
      .then(({ transactions: loaded, importedCount }) => {
        if (cancelled) return;
        setTransactions(loaded);
        setTransactionsReady(true);
        setTransactionsUserId(session.user.id);
        setTransactionSyncNotice(current => current || importedCount > 0);
      })
      .catch(error => {
        if (cancelled) return;
        console.error('Falha ao sincronizar lançamentos:', error);
        setTransactionSyncError(error instanceof Error ? error.message : 'Falha ao sincronizar seus lançamentos.');
      });
    return () => { cancelled = true; };
  }, [session && session.user ? session.user.id : null, syncAttempt]);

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
    if (transactionsReady) localStorage.setItem('transactions', JSON.stringify(transactions));
  }, [transactions, transactionsReady]);

  const addTransactions = async (newItems: Omit<Transaction, 'id'>[]) => {
    if (mustBeBlocked) return;
    const preparedItems = newItems.map(t => ({
      ...t,
      id: Math.random().toString(36).substr(2, 9)
    }));
    if (!session || !session.user) return;
    try {
      await saveTransactions(session.user.id, preparedItems);
      setTransactions(prev => [...preparedItems, ...prev]);
    } catch (error) {
      console.error('Falha ao salvar lançamentos no Supabase:', error);
      throw error;
    }
  };

  const deleteTransaction = async (id: string, deleteSeries?: boolean) => {
    if (mustBeBlocked) return;
    if (deleteSeries) {
      // Encontrar o groupId da transação
      const target = transactions.find(t => t.id === id);
      const groupKey = target ? getInstallmentGroupKey(target) : undefined;
      if (groupKey) {
        // Deletar todas as parcelas, inclusive registros antigos sem groupId.
        const ids = transactions.filter(t => getInstallmentGroupKey(t) === groupKey).map(t => t.id);
        try { if (session && session.user) await removeTransactions(session.user.id, ids); }
        catch (error) { console.error('Falha ao excluir lançamentos:', error); window.alert('Não foi possível sincronizar a exclusão. Tente novamente.'); return; }
        setTransactions(prev => prev.filter(t => getInstallmentGroupKey(t) !== groupKey));
        return;
      }
    }
    // Deletar apenas esta
    try { if (session && session.user) await removeTransactions(session.user.id, [id]); }
    catch (error) { console.error('Falha ao excluir lançamento:', error); window.alert('Não foi possível sincronizar a exclusão. Tente novamente.'); return; }
    setTransactions(prev => prev.filter(t => t.id !== id));
  };

  const updateTransaction = async (id: string, updatedData: Omit<Transaction, 'id'>) => {
    if (mustBeBlocked) return;
    const target = transactions.find(t => t.id === id);
    const groupKey = target ? getInstallmentGroupKey(target) : undefined;

    const updatedTransactions = transactions.map(transaction => {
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
    });
    const changed = updatedTransactions.filter(transaction => {
      const original = transactions.find(item => item.id === transaction.id);
      return original && JSON.stringify(original) !== JSON.stringify(transaction);
    });
    try {
      if (session && session.user) await saveTransactions(session.user.id, changed);
      setTransactions(updatedTransactions);
    } catch (error) {
      console.error('Falha ao atualizar lançamentos:', error);
      throw error;
    }
  };

  // Revalida o bloqueio manual enquanto a sessão estiver aberta. Sem isso,
  // a verificação feita no login fica desatualizada quando o admin bloqueia
  // uma conta que já está usando o aplicativo.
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

    // Realtime pode estar desabilitado; polling cobre esse caso e reconexões.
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
  const currentUserId = session && session.user ? session.user.id : null;

  if (isAuthenticated && (!transactionsReady || transactionsUserId !== currentUserId)) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-white dark:bg-slate-900 px-6">
        <div className="w-full max-w-md text-center">
          {transactionSyncError ? (
            <>
              <span className="material-symbols-outlined text-rose-500 text-4xl">cloud_off</span>
              <h1 className="mt-3 text-lg font-bold text-slate-800 dark:text-white">Não foi possível sincronizar seus lançamentos</h1>
              <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">{transactionSyncError}</p>
              <button onClick={() => setSyncAttempt(value => value + 1)} className="mt-5 rounded-xl bg-blue-600 px-5 py-3 font-semibold text-white">Tentar novamente</button>
              {!isPrivacyUnlocked && session && session.user && (
        <PrivacyLockModal onUnlock={() => setIsPrivacyUnlocked(true)} />
      )}
    </>
          ) : (
            <>
              <img
                src={logo}
                alt="Controle Financeiro"
                className="mx-auto h-24 w-24 animate-pulse object-contain"
              />
              <span className="material-symbols-outlined mt-3 animate-spin text-blue-600 text-3xl">progress_activity</span>
              <p className="mt-3 text-sm font-medium text-slate-500 dark:text-slate-400">Sincronizando seus lançamentos com segurança…</p>
              {!isPrivacyUnlocked && session && session.user && (
        <PrivacyLockModal onUnlock={() => setIsPrivacyUnlocked(true)} />
      )}
    </>
          )}
        </div>
      </div>
    );
  }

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

          <Route element={isAuthenticated ? <Layout showPhoneReminder={!mustBeBlocked} /> : <Navigate to="/login" replace />}>
            <Route index element={<Dashboard transactions={transactions} deleteTransaction={deleteTransaction} showPhoneReminder={!mustBeBlocked} userId={session && session.user ? session.user.id : ''} userName={session && session.user ? (session.user.user_metadata?.full_name || session.user.email?.split('@')[0] || '') : ''} />} />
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
      {transactionSyncNotice && currentUserId && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/60 px-5 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="sync-success-title">
          <div className="w-full max-w-md rounded-3xl bg-white p-7 text-center shadow-2xl dark:bg-slate-900">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100 text-emerald-600 dark:bg-emerald-900/40 dark:text-emerald-300">
              <span className="material-symbols-outlined text-4xl">cloud_done</span>
            </div>
            <h2 id="sync-success-title" className="mt-4 text-xl font-bold text-slate-900 dark:text-white">Seus lançamentos foram sincronizados!</h2>
            <img
              src="/controlemensalBanner.jpeg"
              alt="Controle Mensal aberto em um computador e em um celular"
              className="mt-4 max-h-36 w-full rounded-2xl bg-slate-50 object-contain dark:bg-slate-800"
            />
            <p className="mt-4 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
              Agora você pode acessar seu histórico em outros celulares, computadores e navegadores. Basta entrar em sua conta pelo navegador:
              <strong className="block">controle-mensal.vercel.app</strong>
              <span className="block">ou pelo aplicativo.</span>
            </p>
            <button onClick={() => setTransactionSyncNotice(false)} className="mt-6 w-full rounded-xl bg-blue-600 px-5 py-3 font-bold text-white">Continuar</button>
          </div>
        </div>
      )}
      {!isPrivacyUnlocked && session && session.user && (
        <PrivacyLockModal onUnlock={() => setIsPrivacyUnlocked(true)} />
      )}
    </>
  );
};

export default App;
