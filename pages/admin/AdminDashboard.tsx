import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import {
  getAdminStats,
  getRealtimeActivities,
  getUsersList,
  getSubscriptionsList,
  AdminStats,
  AccessActivity,
  AdminUser,
  SubscriptionItem,
} from '../../lib/adminService';

const AdminDashboard: React.FC = () => {
  const [stats, setStats] = useState<AdminStats>({
    totalUsers: 118,
    activeSubscriptions: 0,
    totalAccesses: 603,
    monthlyAccesses: 0,
    todayAccesses: 5,
    mrrValue: 0,
    expiringIn5Days: 0,
  });
  const [activities, setActivities] = useState<AccessActivity[]>([]);
  const [followupUsers, setFollowupUsers] = useState<AdminUser[]>([]);
  const [followupSubscriptions, setFollowupSubscriptions] = useState<SubscriptionItem[]>([]);
  const [followupsLive, setFollowupsLive] = useState(false);
  const [isLive, setIsLive] = useState(false);
  const [loading, setLoading] = useState(true);
  const [showSqlModal, setShowSqlModal] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    loadData();

    // 1. Ouvir novos logs de acesso em TEMPO REAL via Supabase Realtime
    const logsChannel = supabase
      .channel('admin-realtime-logs')
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'access_logs' },
        (payload) => {
          const newLog = payload.new as any;
          if (newLog) {
            const d = new Date(newLog.created_at || new Date());
            const hours = String(d.getHours()).padStart(2, '0');
            const minutes = String(d.getMinutes()).padStart(2, '0');
            const day = String(d.getDate()).padStart(2, '0');
            const month = String(d.getMonth() + 1).padStart(2, '0');
            const year = d.getFullYear();

            const formattedItem: AccessActivity = {
              id: newLog.id || String(Date.now()),
              action: newLog.action || 'Visita ao Sistema',
              userName: newLog.user_name || 'Usuário',
              userEmail: newLog.user_email || '',
              time: `${hours}:${minutes}`,
              date: `${day}/${month}/${year}`,
              timestamp: newLog.created_at || new Date().toISOString(),
            };

            setActivities((prev) => [formattedItem, ...prev]);
            setStats((prev) => ({
              ...prev,
              totalAccesses: prev.totalAccesses + 1,
              monthlyAccesses: prev.monthlyAccesses + 1,
              todayAccesses: prev.todayAccesses + 1,
            }));
          }
        }
      )
      .subscribe();

    // 2. Ouvir atualizações de perfis e assinaturas em TEMPO REAL
    const profilesChannel = supabase
      .channel('admin-realtime-profiles')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'profiles' },
        () => {
          // Atualiza dados quando um usuário mudar de status
          getAdminStats().then((res) => setStats(res.stats));
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'subscriptions' },
        () => {
          getAdminStats().then((res) => setStats(res.stats));
        }
      )
      .subscribe();

    // 3. Atualização periódica a cada 15 segundos
    const interval = setInterval(() => {
      loadData(false);
    }, 15000);

    return () => {
      supabase.removeChannel(logsChannel);
      supabase.removeChannel(profilesChannel);
      clearInterval(interval);
    };
  }, []);

  const loadData = async (showLoading = true) => {
    if (showLoading) setLoading(true);
    const [statsRes, acts, usersRes, subscriptionsRes] = await Promise.all([
      getAdminStats(),
      getRealtimeActivities(),
      getUsersList(),
      getSubscriptionsList(),
    ]);
    setStats(statsRes.stats);
    setIsLive(statsRes.isLive);
    setActivities(acts);
    setFollowupUsers(usersRes.users);
    setFollowupSubscriptions(subscriptionsRes.subscriptions);
    setFollowupsLive(usersRes.isLive && subscriptionsRes.isLive);
    if (showLoading) setLoading(false);
  };

  const handleCopySql = () => {
    const sqlCode = `-- Sincronização direta dos 118 usuários reais do Supabase:
create table if not exists public.profiles (
  id uuid references auth.users(id) on delete cascade primary key,
  email text,
  full_name text,
  role text default 'CLIENT',
  status text default 'Ativo',
  plan text default 'GRATUITO',
  created_at timestamptz default now()
);

alter table public.profiles enable row level security;
drop policy if exists "Permitir leitura profiles" on public.profiles;
create policy "Permitir leitura profiles" on public.profiles for select to authenticated using (true);
drop policy if exists "Permitir all profiles" on public.profiles;
create policy "Permitir all profiles" on public.profiles for all to authenticated using (true);

insert into public.profiles (id, email, full_name, role, status, plan, created_at)
select id, email, coalesce(raw_user_meta_data->>'full_name', split_part(email, '@', 1)),
  case when lower(email) = 'helder.ruiz.marcelino@gmail.com' then 'ADMIN' else 'CLIENT' end,
  'Ativo', 'GRATUITO', created_at
from auth.users on conflict (id) do nothing;

create or replace function public.get_admin_users()
returns table (id uuid, email text, full_name text, role text, status text, plan text, created_at timestamptz)
security definer language plpgsql as $$
begin
  return query select u.id, u.email::text,
    coalesce(p.full_name, u.raw_user_meta_data->>'full_name', split_part(u.email, '@', 1))::text,
    coalesce(p.role, case when lower(u.email) = 'helder.ruiz.marcelino@gmail.com' then 'ADMIN' else 'CLIENT' end)::text,
    coalesce(p.status, 'Ativo')::text, coalesce(p.plan, 'GRATUITO')::text, u.created_at
  from auth.users u left join public.profiles p on p.id = u.id order by u.created_at desc;
end; $$;
grant execute on function public.get_admin_users() to authenticated, anon;

create table if not exists public.access_logs (
  id uuid default gen_random_uuid() primary key,
  user_id uuid references auth.users(id) on delete set null,
  user_name text,
  user_email text,
  action text default 'Visita ao Sistema',
  created_at timestamptz default now()
);
alter table public.access_logs enable row level security;
drop policy if exists "Logs insert livre" on public.access_logs;
create policy "Logs insert livre" on public.access_logs for insert with check (true);
drop policy if exists "Logs select livre" on public.access_logs;
create policy "Logs select livre" on public.access_logs for select to authenticated using (true);

create table if not exists public.subscriptions (
  id uuid default gen_random_uuid() primary key,
  user_id uuid references auth.users(id) on delete cascade,
  user_name text,
  user_email text,
  plan_name text default 'Mensal R$ 4,99',
  amount numeric(10,2) default 4.99,
  status text default 'ativa',
  created_at timestamptz default now()
);
alter table public.subscriptions enable row level security;
drop policy if exists "Subs select livre" on public.subscriptions;
create policy "Subs select livre" on public.subscriptions for all to authenticated using (true);`;

    navigator.clipboard.writeText(sqlCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  const dayMs = 24 * 60 * 60 * 1000;
  const now = Date.now();
  const daysAgo = (timestamp?: string | null) => {
    if (!timestamp) return null;
    const parsed = new Date(timestamp).getTime();
    return Number.isFinite(parsed) ? Math.max(0, Math.floor((now - parsed) / dayMs)) : null;
  };
  const ageText = (days: number) => days === 0 ? 'hoje' : days === 1 ? 'há 1 dia' : `há ${days} dias`;
  const dateText = (timestamp: string) => new Intl.DateTimeFormat('pt-BR').format(new Date(timestamp));
  const newUsers = followupUsers
    .filter(user => {
      const age = daysAgo(user.createdAtTimestamp);
      return age !== null && age <= 7;
    })
    .sort((a, b) => new Date(b.createdAtTimestamp || 0).getTime() - new Date(a.createdAtTimestamp || 0).getTime())
    .map(user => ({ id: user.id, name: user.name, email: user.email, detail: `Cadastro ${ageText(daysAgo(user.createdAtTimestamp) || 0)}` }));
  const trialsEndingSoon = followupUsers
    .filter(user => user.status === 'Ativo' && user.planSubtitle?.includes('TRIAL'))
    .map(user => {
      const expiration = user.planExpiresAt || (user.createdAtTimestamp
        ? new Date(new Date(user.createdAtTimestamp).getTime() + 30 * dayMs).toISOString()
        : null);
      const remaining = expiration ? Math.ceil((new Date(expiration).getTime() - now) / dayMs) : null;
      return { user, expiration, remaining };
    })
    .filter(item => item.remaining !== null && item.remaining >= 0 && item.remaining <= 7)
    .sort((a, b) => (a.remaining || 0) - (b.remaining || 0))
    .map(({ user, expiration, remaining }) => ({
      id: user.id,
      name: user.name,
      email: user.email,
      detail: remaining === 0 ? 'Trial termina hoje' : `Trial termina em ${remaining} ${remaining === 1 ? 'dia' : 'dias'}`,
      date: expiration ? dateText(expiration) : '',
    }));
  const blockedUsers = followupUsers
    .filter(user => user.status === 'Bloqueado')
    .map(user => {
      const isManual = user.planSubtitle?.includes('MANUAL') || Boolean(user.blockedAt);
      const blockedDate = isManual
        ? user.blockedAt
        : user.planExpiresAt || (user.createdAtTimestamp
          ? new Date(new Date(user.createdAtTimestamp).getTime() + 30 * dayMs).toISOString()
          : null);
      const age = daysAgo(blockedDate);
      return {
        id: user.id,
        name: user.name,
        email: user.email,
        detail: age === null
          ? 'Bloqueio anterior ao registro da data'
          : isManual ? `Bloqueado ${ageText(age)}` : `Trial vencido ${ageText(age)}`,
        sortAge: age ?? -1,
      };
    })
    .sort((a, b) => b.sortAge - a.sortAge);
  const expiredSubscriptions = followupSubscriptions
    .filter(subscription => {
      if (!subscription.expiresAtTimestamp) return false;
      return new Date(subscription.expiresAtTimestamp).getTime() < now;
    })
    .map(subscription => {
      const days = daysAgo(subscription.expiresAtTimestamp) || 0;
      return {
        id: subscription.userId || subscription.id,
        name: subscription.userName,
        email: subscription.userEmail,
        detail: `Assinatura vencida ${ageText(days)}`,
        sortAge: days,
      };
    })
    .sort((a, b) => b.sortAge - a.sortAge);

  const followupSections = [
    { title: `Novos usuários • 7 dias (${newUsers.length})`, icon: 'person_add', color: 'text-cyan-400', href: '/admin/users', items: newUsers, empty: 'Nenhum cadastro recente.' },
    { title: `Trials terminando • 7 dias (${trialsEndingSoon.length})`, icon: 'hourglass_top', color: 'text-amber-400', href: '/admin/users', items: trialsEndingSoon, empty: 'Nenhum trial perto do fim.' },
    { title: `Usuários bloqueados (${blockedUsers.length})`, icon: 'block', color: 'text-rose-400', href: '/admin/users', items: blockedUsers, empty: 'Nenhum usuário bloqueado.' },
    { title: `Assinaturas vencidas (${expiredSubscriptions.length})`, icon: 'credit_card_off', color: 'text-orange-400', href: '/admin/subscriptions', items: expiredSubscriptions, empty: 'Nenhuma assinatura vencida.' },
  ];

  return (
    <div className="space-y-8 animate-fadeIn">
      {/* Top Banner / Sync Info */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-[#0d162d] border border-[#1a2747] p-4 sm:p-5 rounded-2xl">
        <div className="flex items-center gap-3.5">
          <div className={`w-3 h-3 rounded-full ${isLive ? 'bg-emerald-500 animate-pulse' : 'bg-amber-400'}`} />
          <div>
            <h2 className="text-sm font-semibold text-white">
              {isLive ? 'Conectado ao Supabase (Dados Reais em Tempo Real)' : 'Painel de Administração Ativo'}
            </h2>
            <p className="text-xs text-slate-400">
              {isLive
                ? 'Os 118 usuários reais e logs do seu Supabase estão conectados e sincronizados.'
                : 'Para ver seus 118 usuários reais direto do banco de dados, execute o script SQL rápido no Supabase.'}
            </p>
          </div>
        </div>

        <button
          onClick={() => setShowSqlModal(true)}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-blue-600/20 border border-blue-500/30 text-blue-300 hover:bg-blue-600/30 hover:text-white text-xs font-semibold transition shrink-0"
        >
          <span className="material-symbols-outlined text-base">code</span>
          <span>Script SQL Supabase</span>
        </button>
      </div>

      {/* Page Title */}
      <div className="flex items-center justify-between">
        <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
          Dashboard
        </h1>
        <button
          onClick={loadData}
          disabled={loading}
          className="p-2 rounded-xl bg-white/[0.04] border border-white/5 text-slate-400 hover:text-white transition"
          title="Recarregar dados"
        >
          <span className={`material-symbols-outlined text-lg ${loading ? 'animate-spin' : ''}`}>
            sync
          </span>
        </button>
      </div>

      {/* 5 Stat Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-3 2xl:grid-cols-6 gap-4">
        {/* Card 1: TOTAL DE USUÁRIOS */}
        <div className="bg-[#0c142b] border border-[#172445] rounded-2xl p-5 flex flex-col justify-between hover:border-blue-500/30 transition shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
              Total de Usuários
            </span>
            <div className="w-9 h-9 rounded-xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center text-blue-400">
              <span className="material-symbols-outlined text-lg">group</span>
            </div>
          </div>
          <div className="mt-4">
            <span className="text-3xl sm:text-4xl font-extrabold text-white tracking-tight">
              {stats.totalUsers}
            </span>
          </div>
        </div>

        {/* Card 2: ASSINATURAS ATIVAS */}
        <div className="bg-[#0c142b] border border-[#172445] rounded-2xl p-5 flex flex-col justify-between hover:border-emerald-500/30 transition shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
              Assinaturas Ativas
            </span>
            <div className="w-9 h-9 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400">
              <span className="material-symbols-outlined text-lg">credit_card</span>
            </div>
          </div>
          <div className="mt-4">
            <span className="text-3xl sm:text-4xl font-extrabold text-white tracking-tight">
              {stats.activeSubscriptions}
            </span>
          </div>
        </div>

        {/* Card 3: MRR */}
        <div className="bg-[#0c142b] border border-[#172445] rounded-2xl p-5 flex flex-col justify-between hover:border-green-500/30 transition shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
              MRR (Receita Mensal)
            </span>
            <div className="w-9 h-9 rounded-xl bg-green-500/10 border border-green-500/20 flex items-center justify-center text-green-400">
              <span className="material-symbols-outlined text-lg">trending_up</span>
            </div>
          </div>
          <div className="mt-4">
            <span className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
              R$ {stats.mrrValue.toFixed(2).replace('.', ',')}
            </span>
            {stats.expiringIn5Days > 0 && (
              <p className="text-[11px] text-amber-400 font-semibold mt-1">
                ⚠ {stats.expiringIn5Days} venc. em 5 dias
              </p>
            )}
          </div>
        </div>

        {/* Card 4: ACESSOS TOTAIS */}
        <div className="bg-[#0c142b] border border-[#172445] rounded-2xl p-5 flex flex-col justify-between hover:border-amber-500/30 transition shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
              Acessos Totais
            </span>
            <div className="w-9 h-9 rounded-xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-400">
              <span className="material-symbols-outlined text-lg">bar_chart</span>
            </div>
          </div>
          <div className="mt-4">
            <span className="text-3xl sm:text-4xl font-extrabold text-white tracking-tight">
              {stats.totalAccesses}
            </span>
          </div>
        </div>

        {/* Card 5: ACESSOS NO MÊS ATUAL */}
        <div className="bg-[#0c142b] border border-[#172445] rounded-2xl p-5 flex flex-col justify-between hover:border-violet-500/30 transition shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
              Acessos no Mês
            </span>
            <div className="w-9 h-9 rounded-xl bg-violet-500/10 border border-violet-500/20 flex items-center justify-center text-violet-400">
              <span className="material-symbols-outlined text-lg">calendar_month</span>
            </div>
          </div>
          <div className="mt-4">
            <span className="text-3xl sm:text-4xl font-extrabold text-white tracking-tight">
              {stats.monthlyAccesses}
            </span>
            <p className="mt-1 text-[10px] font-medium text-slate-500">
              01 a {new Date().getDate()} de {new Intl.DateTimeFormat('pt-BR', { month: 'long' }).format(new Date())}
            </p>
          </div>
        </div>

        {/* Card 6: ACESSOS HOJE */}
        <div className="bg-[#0c142b] border border-[#172445] rounded-2xl p-5 flex flex-col justify-between hover:border-cyan-500/30 transition shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
              Acessos Hoje
            </span>
            <div className="w-9 h-9 rounded-xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center text-cyan-400">
              <span className="material-symbols-outlined text-lg">navigation</span>
            </div>
          </div>
          <div className="mt-4">
            <span className="text-3xl sm:text-4xl font-extrabold text-white tracking-tight">
              {stats.todayAccesses}
            </span>
          </div>
        </div>
      </div>

      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold text-white">Acompanhamento de contas</h2>
            <p className="mt-1 text-xs text-slate-400">Cadastros recentes, trials e vencimentos que podem precisar de atenção.</p>
          </div>
          <span className={`text-[10px] font-semibold ${followupsLive ? 'text-emerald-400' : 'text-amber-400'}`}>
            {followupsLive ? 'Dados atualizados' : 'Aguardando dados do Supabase'}
          </span>
        </div>
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          {followupSections.map(section => (
            <div key={section.title} className="rounded-2xl border border-[#172445] bg-[#0c142b] p-4 sm:p-5">
              <div className="mb-3 flex items-center justify-between gap-3 border-b border-[#172445] pb-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className={`material-symbols-outlined ${section.color}`}>{section.icon}</span>
                  <h3 className="truncate text-sm font-bold text-white">{section.title}</h3>
                </div>
                <Link to={section.href} className="shrink-0 text-[11px] font-semibold text-blue-400 hover:text-blue-300">Ver usuários</Link>
              </div>
              {section.items.length === 0 ? (
                <p className="py-3 text-xs text-slate-500">{section.empty}</p>
              ) : (
                <ul className="divide-y divide-[#172445]">
                  {section.items.slice(0, 5).map(item => (
                    <li key={item.id} className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-slate-200">{item.name}</p>
                        <p className="truncate text-[10px] text-slate-500">{item.email}</p>
                      </div>
                      <span className="shrink-0 text-right text-[10px] font-medium text-slate-400">
                        {item.detail}{'date' in item && item.date ? ` • ${item.date}` : ''}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              {section.items.length > 5 && <p className="mt-3 text-[10px] text-slate-500">E mais {section.items.length - 5} contas.</p>}
            </div>
          ))}
        </div>
      </section>

      {/* Atividade em Tempo Real com Rolagem (Scroll) */}
      <div className="bg-[#0c142b] border border-[#172445] rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="flex items-center justify-between border-b border-[#172445] pb-4">
          <div className="flex items-center gap-3">
            <span className="material-symbols-outlined text-amber-400 text-2xl">
              show_chart
            </span>
            <h2 className="text-lg font-bold text-white tracking-tight">
              Atividade em Tempo Real
            </h2>
          </div>
          <span className="text-[10px] font-bold uppercase tracking-wider px-3 py-1 rounded-full bg-[#172445] text-slate-400">
            Mostrando {activities.length} Atividades
          </span>
        </div>

        {/* Scrollable Activity List */}
        <div className="max-h-[380px] overflow-y-auto pr-2 space-y-3 scrollbar-thin">
          {activities.map((activity) => (
            <div
              key={activity.id}
              className="bg-[#080e1f] border border-[#152140] hover:border-blue-500/30 rounded-xl p-4 flex items-center justify-between transition-all"
            >
              <div className="flex items-center gap-4">
                <div className="w-10 h-10 rounded-xl bg-[#111c38] border border-blue-500/20 flex items-center justify-center text-cyan-400 shrink-0">
                  <span className="material-symbols-outlined text-lg rotate-45">
                    navigation
                  </span>
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-white leading-tight">
                    {activity.action}
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5 truncate">
                    {activity.userName}
                  </p>
                </div>
              </div>

              <div className="text-right shrink-0">
                <div className="flex items-center justify-end gap-1.5 text-xs font-semibold text-slate-300">
                  <span className="material-symbols-outlined text-xs text-slate-500">
                    schedule
                  </span>
                  <span>{activity.time}</span>
                </div>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {activity.date}
                </p>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Modal Script SQL com instruções claras */}
      {showSqlModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#0d162f] border border-[#1d2a4e] rounded-2xl max-w-2xl w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#1d2a4e] pb-4">
              <div className="flex items-center gap-3">
                <span className="material-symbols-outlined text-amber-500 text-2xl">
                  database
                </span>
                <h3 className="text-lg font-bold text-white">
                  Sincronizar 118 Usuários Reais do Supabase
                </h3>
              </div>
              <button
                onClick={() => setShowSqlModal(false)}
                className="text-slate-400 hover:text-white"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>

            <div className="space-y-2 text-xs text-slate-300 leading-relaxed">
              <p>
                Como os usuários do seu aplicativo estão cadastrados no módulo de autenticação interna do Supabase (<strong>auth.users</strong>), o Supabase exige uma permissão simples para que o painel admin consiga listar os 118 usuários reais.
              </p>
              <p className="text-amber-400 font-semibold">
                Passo a passo (leva menos de 1 minuto):
              </p>
              <ol className="list-decimal list-inside space-y-1 text-slate-300 bg-[#070c1a] p-3 rounded-xl border border-white/5">
                <li>Clique no botão azul abaixo <strong>"Copiar Script SQL"</strong>.</li>
                <li>Abra seu <strong>Supabase Dashboard</strong> &gt; menu lateral esquerdo <strong>SQL Editor</strong>.</li>
                <li>Clique em <strong>New Query</strong>, cole o código e clique em <strong>Run</strong> (botão verde).</li>
              </ol>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                onClick={() => setShowSqlModal(false)}
                className="px-4 py-2 rounded-xl bg-white/5 text-slate-300 hover:text-white text-xs font-semibold transition"
              >
                Fechar
              </button>
              <button
                onClick={handleCopySql}
                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold flex items-center gap-2 transition shadow-lg shadow-blue-600/30"
              >
                <span className="material-symbols-outlined text-sm">
                  {copied ? 'check' : 'content_copy'}
                </span>
                <span>{copied ? 'Copiado para a Área de Transferência!' : 'Copiar Script SQL'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminDashboard;
