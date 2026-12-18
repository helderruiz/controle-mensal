import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Transaction, TransactionType } from '../types';
import { filterByMonth, formatBRL, formatDateToYYYYMMDD, parseDateSafe } from '../utils';
import SummaryCard from '../components/SummaryCard';
import TransactionItem from '../components/TransactionItem';
import MonthlyGoalCard from '../components/MonthlyGoalCard';
import ContactUpdatePrompt from '../components/ContactUpdatePrompt';
import {
  DashboardPreferences,
  DEFAULT_DASHBOARD_PREFERENCES,
  getDashboardPreferences,
  saveDashboardPreferences,
} from '../lib/dashboardPreferences';

interface DashboardProps {
  transactions: Transaction[];
  deleteTransaction: (id: string, deleteSeries?: boolean) => void;
  showPhoneReminder?: boolean;
  userId?: string;
  userName?: string;
}

const months = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'
];

const Dashboard: React.FC<DashboardProps> = ({ transactions, deleteTransaction, showPhoneReminder = true, userId = '', userName = '' }) => {
  const navigate = useNavigate();
  const today = new Date();
  const hour = today.getHours();
  const greeting = hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite';
  const firstName = userName.trim().split(/\s+/)[0];
  
  const [currentDate, setCurrentDate] = useState(() => {
    const saved = sessionStorage.getItem('activeMonthDate');
    return saved ? parseDateSafe(saved) : new Date();
  });

  const [showMonthPicker, setShowMonthPicker] = useState(false);
  const [sortMode, setSortMode] = useState<'date_desc' | 'date_asc' | 'highest' | 'lowest'>('date_desc');
  const [showSortMenu, setShowSortMenu] = useState(false);
  const [dashboardPreferences, setDashboardPreferences] = useState<DashboardPreferences>(() => {
    if (userId) {
      try {
        const cached = localStorage.getItem(`cm_dashboard_prefs_${userId}`);
        if (cached) return JSON.parse(cached);
      } catch {}
    }
    return { browserAccess: false, streak: false, insight: false, monthlyGoal: false };
  });
  const [addressCopied, setAddressCopied] = useState(false);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    void getDashboardPreferences(userId)
      .then(preferences => {
        if (active) {
          setDashboardPreferences(preferences);
          try {
            localStorage.setItem(`cm_dashboard_prefs_${userId}`, JSON.stringify(preferences));
          } catch {}
        }
      })
      .catch(error => console.error('Não foi possível carregar as preferências do painel:', error));
    return () => { active = false; };
  }, [userId]);

  const hideDashboardCard = async (key: keyof DashboardPreferences) => {
    const previous = dashboardPreferences;
    const updated = { ...previous, [key]: false };
    setDashboardPreferences(updated);
    if (userId) {
      try {
        localStorage.setItem(`cm_dashboard_prefs_${userId}`, JSON.stringify(updated));
      } catch {}
    }
    try {
      if (userId) await saveDashboardPreferences(userId, updated);
    } catch (error) {
      console.error('Não foi possível salvar as preferências do painel:', error);
      setDashboardPreferences(previous);
      window.alert('Não foi possível salvar essa preferência. Tente novamente.');
    }
  };

  const copyBrowserAddress = async () => {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText('https://controle-mensal.vercel.app');
      } else {
        const field = document.createElement('textarea');
        field.value = 'https://controle-mensal.vercel.app';
        field.style.position = 'fixed';
        field.style.opacity = '0';
        document.body.appendChild(field);
        field.select();
        const copied = document.execCommand('copy');
        field.remove();
        if (!copied) throw new Error('Clipboard unavailable');
      }
      setAddressCopied(true);
      window.setTimeout(() => setAddressCopied(false), 1800);
    } catch (error) {
      console.error('Não foi possível copiar o endereço:', error);
      window.alert('Não foi possível copiar o endereço neste aparelho.');
    }
  };

  // Atualiza quickDate e sessionStorage sempre que o mês ativo muda
  useEffect(() => {
    const isCurrentMonth = 
      currentDate.getMonth() === today.getMonth() && 
      currentDate.getFullYear() === today.getFullYear();
    
    const newQuickDate = isCurrentMonth 
      ? formatDateToYYYYMMDD(today)
      : formatDateToYYYYMMDD(new Date(currentDate.getFullYear(), currentDate.getMonth(), 1));
    
    sessionStorage.setItem('activeMonthDate', newQuickDate);
  }, [currentDate]);

  const handlePrevMonth = () =>
    setCurrentDate(prev => new Date(prev.getFullYear(), prev.getMonth() - 1, 1));

  const handleNextMonth = () =>
    setCurrentDate(prev => new Date(prev.getFullYear(), prev.getMonth() + 1, 1));

  const handleSelectMonthYear = (monthIndex: number, year: number) => {
    setCurrentDate(new Date(year, monthIndex, 1));
    setShowMonthPicker(false);
  };

  const filteredTransactions = filterByMonth(transactions, currentDate);

  const entries = filteredTransactions
    .filter(t => t.type === TransactionType.ENTRY)
    .reduce((acc, curr) => acc + curr.amount, 0);

  const exits = filteredTransactions
    .filter(t => t.type === TransactionType.EXIT)
    .reduce((acc, curr) => acc + curr.amount, 0);

  const balance = entries - exits;

  const [hideBalance, setHideBalance] = useState(() => {
    const saved = localStorage.getItem('hideBalance');
    return saved ? JSON.parse(saved) : false;
  });

  useEffect(() => {
    localStorage.setItem('hideBalance', JSON.stringify(hideBalance));
  }, [hideBalance]);

  const setHideBalanceToggled = () => setHideBalance(prev => !prev);

  // Insight automático comparando com o mês anterior
  const prevMonthDate = new Date(currentDate.getFullYear(), currentDate.getMonth() - 1, 1);
  const prevExits = filterByMonth(transactions, prevMonthDate)
    .filter(t => t.type === TransactionType.EXIT)
    .reduce((acc, curr) => acc + curr.amount, 0);
  const exitDiffPct = prevExits > 0 ? Math.round(((exits - prevExits) / prevExits) * 100) : null;

  const currentMonthTransactions = React.useMemo(() => {
    const list = [...filteredTransactions];
    if (sortMode === 'highest') {
      return list.sort((a, b) => b.amount - a.amount);
    }
    if (sortMode === 'lowest') {
      return list.sort((a, b) => a.amount - b.amount);
    }
    if (sortMode === 'date_asc') {
      return list.sort((a, b) => parseDateSafe(a.date).getTime() - parseDateSafe(b.date).getTime());
    }
    return list.sort((a, b) => parseDateSafe(b.date).getTime() - parseDateSafe(a.date).getTime());
  }, [filteredTransactions, sortMode]);

  // Gerar anos para o modal de seleção (ano atual +/- 3 anos)
  const currentYear = currentDate.getFullYear();
  const availableYears = Array.from({ length: 7 }, (_, i) => currentYear - 3 + i);

  // Calcular sequência de dias (Streak) com lançamentos
  const { streakDays, hasLoggedToday } = React.useMemo(() => {
    const dateSet = new Set(
      transactions.map(t => (t.date || '').slice(0, 10)).filter(Boolean)
    );
    const todayStr = formatDateToYYYYMMDD(today);
    const loggedToday = dateSet.has(todayStr);

    let count = 0;
    const cursor = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    if (!loggedToday) {
      cursor.setDate(cursor.getDate() - 1);
    }

    while (dateSet.has(formatDateToYYYYMMDD(cursor))) {
      count++;
      cursor.setDate(cursor.getDate() - 1);
    }

    return { streakDays: count, hasLoggedToday: loggedToday };
  }, [transactions]);

  return (
    <div className="pb-24 relative">
      <header className="ios-gradient pt-12 pb-20 px-6 rounded-b-[40px] shadow-lg">
        <div className="mb-6 text-white text-xl font-bold font-display">
          {greeting}{firstName ? `, ${firstName}` : ''}
        </div>
        <div className="flex items-center justify-between mb-8">
          <button onClick={handlePrevMonth} className="text-white/80 hover:text-white transition-colors p-1">
            <span className="material-symbols-outlined text-3xl">chevron_left</span>
          </button>
          
          <button 
            onClick={() => setShowMonthPicker(true)}
            className="text-center group flex flex-col items-center cursor-pointer hover:opacity-90 transition-opacity"
          >
            <div className="flex items-center gap-1.5">
              <h1 className="text-white text-xl font-bold font-display uppercase tracking-widest">
                {months[currentDate.getMonth()]} {currentDate.getFullYear()}
              </h1>
              <span className="material-symbols-outlined text-white/80 text-sm group-hover:translate-y-0.5 transition-transform">
                calendar_month
              </span>
            </div>
            <p className="text-blue-100 text-[10px] opacity-80 uppercase font-bold mt-0.5 bg-white/10 px-2 py-0.5 rounded-full">
              Alterar Mês
            </p>
          </button>

          <button onClick={handleNextMonth} className="text-white/80 hover:text-white transition-colors p-1">
            <span className="material-symbols-outlined text-3xl">chevron_right</span>
          </button>
        </div>

        <div className="flex flex-col items-center">
          <p className="flex items-center gap-1 text-blue-100/70 text-xs font-bold uppercase mb-1 cursor-pointer group">
            Saldo do Mês
            <button
              type="button"
              onClick={() => setHideBalanceToggled()}
              aria-label={hideBalance ? 'Mostrar saldo' : 'Esconder saldo'}
              className="p-0.5 rounded-full transition hover:bg-white/10 group-hover:bg-white/10"
            >
              <span className="material-symbols-outlined text-sm leading-none shrink-0">
                {hideBalance ? 'visibility_off' : 'visibility'}
              </span>
            </button>
          </p>
          <p className="text-white text-4xl font-extrabold tracking-tighter">
            {hideBalance ? '***' : `R$ ${formatBRL(balance)}`}
          </p>
        </div>
      </header>

      <div className="px-4 -mt-12 space-y-4">
        <div className="grid grid-cols-2 gap-4">
          <SummaryCard label="Entradas" value={entries} color="text-emerald-600 dark:text-emerald-400" icon="trending_up" isHidden={hideBalance} />
          <SummaryCard label="Saídas" value={exits} color="text-rose-600 dark:text-rose-400" icon="trending_down" isHidden={hideBalance} />
        </div>

        {/* Selinho de Sequência de Dias (Streak) / Lembrete Diário */}
        {dashboardPreferences.browserAccess && (
          <div className="relative flex items-center rounded-2xl border border-indigo-500/25 bg-indigo-500/10 text-indigo-800 dark:text-indigo-200">
            <button type="button" onClick={() => { void copyBrowserAddress(); }} title="Copiar endereço do sistema" className="flex min-w-0 flex-1 items-center gap-2 px-3 py-3 pr-8 text-left">
              <span className="material-symbols-outlined shrink-0 text-lg">{addressCopied ? 'check_circle' : 'content_copy'}</span>
              <span className="whitespace-nowrap text-[10px] font-semibold leading-none">
                {addressCopied ? 'Endereço copiado!' : 'Computador: controle-mensal.vercel.app'}
              </span>
            </button>
            <button
              type="button"
              aria-label="Fechar aviso de acesso pelo navegador"
              onClick={() => { void hideDashboardCard('browserAccess'); }}
              className="absolute right-2 top-2 rounded-full p-0.5 opacity-70 transition hover:bg-indigo-500/10 hover:opacity-100"
            >
              <span className="material-symbols-outlined text-sm leading-none">close</span>
            </button>
          </div>
        )}

        {dashboardPreferences.dailyStreak && (
        <div className={`relative w-full flex items-center rounded-2xl border text-xs font-semibold transition ${
            hasLoggedToday && streakDays > 0
              ? 'bg-amber-500/10 border-amber-500/30 text-amber-700 dark:text-amber-300'
              : 'bg-blue-500/10 border-blue-500/25 text-blue-700 dark:text-blue-300 hover:bg-blue-500/15'
          }`}
        >
          <button type="button" onClick={() => navigate('/transactions')} className="flex min-w-0 flex-1 items-center justify-between px-4 py-2.5 pr-8 text-left">
          <span className="flex items-center gap-2 truncate">
            <span className="text-base shrink-0">{streakDays > 0 ? '🔥' : '📝'}</span>
            <span className="truncate">
              {streakDays > 0 && hasLoggedToday
                ? `${streakDays} ${streakDays === 1 ? 'dia seguido' : 'dias seguidos'} organizando seus gastos`
                : streakDays > 0
                ? `${streakDays} ${streakDays === 1 ? 'dia seguido' : 'dias seguidos'} • Lance hoje para manter!`
                : 'Comece sua sequência hoje! Toque para lançar'}
            </span>
          </span>
          </button>
          <button type="button" aria-label="Ocultar sequência diária" onClick={() => { void hideDashboardCard('dailyStreak'); }} className="absolute right-2 top-2 rounded-full p-0.5 opacity-70 hover:bg-black/5 hover:opacity-100">
            <span className="material-symbols-outlined text-sm leading-none">close</span>
          </button>
        </div>
        )}

        {/* Insight Automático (Comparativo com Mês Anterior) */}
        {exitDiffPct !== null && dashboardPreferences.spendingInsight && (
          <div className={`relative px-4 py-2.5 pr-8 rounded-2xl border text-xs font-medium flex items-center gap-2.5 ${
            exitDiffPct <= 0
              ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-700 dark:text-emerald-300'
              : 'bg-rose-500/10 border-rose-500/25 text-rose-700 dark:text-rose-300'
          }`}>
            <span className="text-base shrink-0">💡</span>
            <span className="min-w-0 flex-1">
              {exitDiffPct < 0 ? (
                <>Você gastou <strong>{Math.abs(exitDiffPct)}% a menos</strong> este mês comparado ao mês passado!</>
              ) : exitDiffPct > 0 ? (
                <>Você gastou <strong>{exitDiffPct}% a mais</strong> este mês comparado ao mês passado.</>
              ) : (
                <>Seus gastos estão no mesmo ritmo do mês passado.</>
              )}
            </span>
            <button type="button" aria-label="Ocultar comparação de gastos" onClick={() => { void hideDashboardCard('spendingInsight'); }} className="absolute right-2 top-2 rounded-full p-0.5 opacity-70 hover:bg-black/5 hover:opacity-100">
              <span className="material-symbols-outlined text-sm leading-none">close</span>
            </button>
          </div>
        )}
        {dashboardPreferences.monthlyGoal && (
          <div className="relative">
            <MonthlyGoalCard currentDate={currentDate} balance={balance} />
            <button type="button" aria-label="Ocultar meta mensal" onClick={() => { void hideDashboardCard('monthlyGoal'); }} className="absolute right-2 top-2 z-10 rounded-full p-0.5 text-slate-500 opacity-70 hover:bg-slate-100 hover:opacity-100 dark:text-slate-300 dark:hover:bg-white/10">
              <span className="material-symbols-outlined text-sm leading-none">close</span>
            </button>
          </div>
        )}
        {showPhoneReminder && <ContactUpdatePrompt />}
      </div>

      <section className="mt-8 px-6">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center space-x-2">
            <span className="material-symbols-outlined text-primary text-xl">list_alt</span>
            <h2 className="text-lg font-bold">Transações de {months[currentDate.getMonth()]}</h2>
          </div>
          <div className="relative">
            <button
              type="button"
              onClick={() => setShowSortMenu(prev => !prev)}
              aria-label="Filtrar e ordenar transações"
              title="Ordenar transações"
              className={`flex items-center justify-center h-9 w-9 rounded-xl transition-colors ${sortMode !== 'date_desc' ? 'bg-primary/10 text-primary' : 'text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'}`}
            >
              <span className="material-symbols-outlined">filter_list</span>
            </button>

            {showSortMenu && (
              <>
                <div className="fixed inset-0 z-20" onClick={() => setShowSortMenu(false)} />
                <div className="absolute right-0 mt-2 w-48 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-xl z-30 py-1.5 overflow-hidden animate-fadeIn">
                  <button
                    type="button"
                    onClick={() => { setSortMode('date_desc'); setShowSortMenu(false); }}
                    className={`w-full px-3.5 py-2.5 text-left text-xs font-semibold flex items-center justify-between transition-colors ${sortMode === 'date_desc' ? 'bg-primary/10 text-primary' : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/50'}`}
                  >
                    <span className="flex items-center gap-2.5">
                      <span className="material-symbols-outlined text-base">calendar_today</span>
                      <span>Por Data</span>
                    </span>
                    <span className="material-symbols-outlined text-base">arrow_downward</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => { setSortMode('date_asc'); setShowSortMenu(false); }}
                    className={`w-full px-3.5 py-2.5 text-left text-xs font-semibold flex items-center justify-between transition-colors ${sortMode === 'date_asc' ? 'bg-primary/10 text-primary' : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/50'}`}
                  >
                    <span className="flex items-center gap-2.5">
                      <span className="material-symbols-outlined text-base">calendar_today</span>
                      <span>Por Data</span>
                    </span>
                    <span className="material-symbols-outlined text-base">arrow_upward</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => { setSortMode('highest'); setShowSortMenu(false); }}
                    className={`w-full px-3.5 py-2.5 text-left text-xs font-semibold flex items-center justify-between transition-colors ${sortMode === 'highest' ? 'bg-primary/10 text-primary' : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/50'}`}
                  >
                    <span className="flex items-center gap-2.5">
                      <span className="material-symbols-outlined text-base">attach_money</span>
                      <span>Maior Valor</span>
                    </span>
                    <span className="material-symbols-outlined text-base">arrow_downward</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => { setSortMode('lowest'); setShowSortMenu(false); }}
                    className={`w-full px-3.5 py-2.5 text-left text-xs font-semibold flex items-center justify-between transition-colors ${sortMode === 'lowest' ? 'bg-primary/10 text-primary' : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/50'}`}
                  >
                    <span className="flex items-center gap-2.5">
                      <span className="material-symbols-outlined text-base">attach_money</span>
                      <span>Menor Valor</span>
                    </span>
                    <span className="material-symbols-outlined text-base">arrow_upward</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
        <div className="max-h-[400px] overflow-y-auto pr-1 scrollbar-hide">
          <div className="space-y-3">
            {currentMonthTransactions.map(t => (
              <TransactionItem 
                key={t.id} 
                transaction={t} 
                onDelete={deleteTransaction} 
                onEdit={(id) => navigate(`/transaction/edit/${id}`)}
                iconSize="sm" 
              />
            ))}
            {currentMonthTransactions.length === 0 && (
              <div className="text-center py-8">
                <span className="material-symbols-outlined text-slate-200 text-5xl">inventory_2</span>
                <p className="text-center text-slate-400 text-sm mt-2">Sem registros em {months[currentDate.getMonth()]}.</p>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Modal de Seleção Direta de Mês e Ano */}
      {showMonthPicker && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-800 rounded-3xl p-6 w-full max-w-sm shadow-2xl animate-in fade-in zoom-in-95">
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-lg font-bold dark:text-white">Selecionar Mês e Ano</h3>
              <button 
                onClick={() => setShowMonthPicker(false)} 
                className="text-slate-400 hover:text-slate-600 dark:hover:text-white"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>

            <div className="mb-4">
              <label className="text-xs font-bold text-slate-400 uppercase mb-2 block">Ano</label>
              <div className="flex gap-2 overflow-x-auto pb-2 scrollbar-hide">
                {availableYears.map(year => (
                  <button
                    key={year}
                    onClick={() => handleSelectMonthYear(currentDate.getMonth(), year)}
                    className={`px-4 py-2 rounded-xl text-xs font-bold shrink-0 transition-all ${
                      year === currentDate.getFullYear()
                        ? 'bg-primary text-white shadow-md'
                        : 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {year}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="text-xs font-bold text-slate-400 uppercase mb-2 block">Mês</label>
              <div className="grid grid-cols-3 gap-2">
                {months.map((monthName, idx) => (
                  <button
                    key={monthName}
                    onClick={() => handleSelectMonthYear(idx, currentDate.getFullYear())}
                    className={`p-3 rounded-2xl text-xs font-bold transition-all text-center ${
                      idx === currentDate.getMonth()
                        ? 'bg-primary text-white shadow-md'
                        : 'bg-slate-50 dark:bg-slate-700/50 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
                    }`}
                  >
                    {monthName.slice(0, 3)}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-6 pt-4 border-t border-slate-100 dark:border-slate-700 flex justify-between gap-2">
              <button
                onClick={() => handleSelectMonthYear(today.getMonth(), today.getFullYear())}
                className="flex-1 py-2.5 text-xs font-bold text-primary bg-primary/10 rounded-xl hover:bg-primary/20"
              >
                Mês Atual
              </button>
              <button
                onClick={() => setShowMonthPicker(false)}
                className="flex-1 py-2.5 text-xs font-bold text-slate-500 bg-slate-100 dark:bg-slate-700 rounded-xl"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}

      <footer className="mt-12 mb-4 text-center">
        <p className="text-slate-400 dark:text-slate-500 text-[10px] uppercase tracking-widest font-bold">Desenvolvido por VirtualZ</p>
      </footer>
    </div>
  );
};

export default Dashboard;
