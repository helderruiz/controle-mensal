import React, { useState, useEffect } from 'react';
import { supabase } from '../../lib/supabase';
import {
  getUsersList,
  toggleUserStatus,
  deleteUser,
  AdminUser,
} from '../../lib/adminService';
import { activateUserSubscription, setUserToTrial } from '../../lib/subscriptionService';

const AdminUsers: React.FC = () => {
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [totalCount, setTotalCount] = useState(118);
  const [isLive, setIsLive] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'Ativo' | 'Bloqueado' | 'Trial' | 'promoPending'>('all');
  const [loading, setLoading] = useState(true);
  const [actionUser, setActionUser] = useState<{ user: AdminUser; action: 'toggle' | 'delete' | 'trial' } | null>(null);
  const [showSqlModal, setShowSqlModal] = useState(false);
  const [copied, setCopied] = useState(false);
  // Modal de +30 dias / cortesia
  const [grantModal, setGrantModal] = useState<{ user: AdminUser; days: number } | null>(null);
  const [grantLoading, setGrantLoading] = useState(false);
  // Modal de disparo de e-mail para bloqueados
  const [showBulkEmailModal, setShowBulkEmailModal] = useState(false);
  const [bulkSubject, setBulkSubject] = useState('Seu acesso ao Controle Mensal aguarda renovação 🚀');
  const [bulkBody, setBulkBody] = useState(
    `Olá!\n\nNotamos que o seu período de teste no Controle Mensal foi encerrado e seu acesso está temporariamente bloqueado.\n\nPara continuar organizando suas finanças com segurança na nuvem, gráficos e controle completo de gastos, basta ativar sua assinatura mensal por apenas R$ 4,99/mês (menos de R$ 0,17 por dia!).\n\nAcesse agora para liberar seu acesso na hora:\nhttps://controle-mensal.vercel.app\n\nQualquer dúvida, estamos à disposição!\n\nAbraços,\nEquipe Controle Mensal\nsuporte.controle.mensal.app@gmail.com`
  );
  // Toast de feedback
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  const showToast = (msg: string, type: 'success' | 'error' = 'success') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3500);
  };

  useEffect(() => {
    loadUsers();

    // Ouvir alterações em profiles em tempo real (bloqueios, ativações, mudanças de plano)
    const channel = supabase
      .channel('admin-realtime-users')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'profiles' },
        () => {
          loadUsers(false);
        }
      )
      .subscribe();

    // Polling a cada 15 segundos
    const interval = setInterval(() => {
      loadUsers(false);
    }, 15000);

    return () => {
      supabase.removeChannel(channel);
      clearInterval(interval);
    };
  }, [search]);

  const loadUsers = async (showLoading = true) => {
    if (showLoading) setLoading(true);
    const res = await getUsersList(search);
    setUsers(res.users);
    setIsLive(res.isLive);
    setTotalCount(res.totalCount);
    if (showLoading) setLoading(false);
  };

  const isPromoPending = (user: AdminUser) =>
    user.status === 'Bloqueado'
    && Boolean(user.phone)
    && Boolean(user.whatsappMarketingConsent)
    && !user.whatsappPromoSentAt;

  const matchesStatusFilter = (user: AdminUser) => {
    if (statusFilter === 'all') return true;
    if (statusFilter === 'Trial') return Boolean(user.planSubtitle?.includes('TRIAL'));
    if (statusFilter === 'promoPending') return isPromoPending(user);
    return user.status === statusFilter;
  };

  const handleMarkWhatsAppPromoSent = async (user: AdminUser) => {
    const { error } = await supabase.rpc('admin_mark_whatsapp_promo_sent', { target_user_id: user.id });
    if (error) {
      showToast('Não foi possível registrar o envio. Confira se a migration de controle de ofertas foi aplicada.', 'error');
      return;
    }
    showToast('Oferta registrada como enviada.');
    loadUsers(false);
  };

  const promoPendingCount = users.filter(isPromoPending).length;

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

  const handleConfirmAction = async () => {
    if (!actionUser) return;
    const { user, action } = actionUser;

    if (action === 'toggle') {
      const nextStatus = user.status === 'Ativo' ? 'Bloqueado' : 'Ativo';
      const res = await toggleUserStatus(user.id, user.status, user.email, user.name);
      if (res.success) {
        showToast(`✅ ${user.name} alterado para ${nextStatus}.`);
      } else {
        showToast('Erro: ' + (res.errorMsg || 'Verifique a conexão'), 'error');
      }
    } else if (action === 'delete') {
      const result = await deleteUser(user.id);
      if (result.success) {
        showToast(`Usuário ${user.name} excluído.`);
      } else {
        showToast(`Não foi possível excluir ${user.name}: ${result.errorMsg || 'erro desconhecido'}`, 'error');
      }
    } else if (action === 'trial') {
      const ok = await setUserToTrial(user.id, user.email, user.name, 30);
      if (ok) {
        showToast(`⏳ ${user.name} colocado em Trial por 30 dias!`);
      } else {
        showToast('Erro ao colocar usuário em Trial.', 'error');
      }
    }

    setActionUser(null);
    await loadUsers();
  };

  const handleGrantSubscription = async (user: AdminUser) => {
    setGrantModal({ user, days: 30 });
  };

  const handleConfirmGrant = async () => {
    if (!grantModal) return;
    setGrantLoading(true);
    try {
      await activateUserSubscription(grantModal.user.id, grantModal.user.email, grantModal.user.name, grantModal.days);
      showToast(`✅ Plano ativado por ${grantModal.days} dias para ${grantModal.user.name}!`);
      setGrantModal(null);
      loadUsers();
    } catch {
      showToast('Erro ao ativar assinatura. Tente novamente.', 'error');
    } finally {
      setGrantLoading(false);
    }
  };

  const handleToggleStatus = async (user: AdminUser) => {
    setActionUser({ user, action: 'toggle' });
  };

  const getRoleBadge = (role: string) => {
    switch (role) {
      case 'ADMIN':
        return (
          <span className="px-3 py-1 rounded-lg text-[10px] font-bold bg-amber-500/10 text-amber-400 border border-amber-500/30 uppercase tracking-wider">
            Admin
          </span>
        );
      case 'PROFESSIONAL':
        return (
          <span className="px-3 py-1 rounded-lg text-[10px] font-bold bg-purple-500/10 text-purple-400 border border-purple-500/30 uppercase tracking-wider">
            Professional
          </span>
        );
      default:
        return (
          <span className="px-3 py-1 rounded-lg text-[10px] font-bold bg-blue-500/10 text-blue-400 border border-blue-500/30 uppercase tracking-wider">
            Client
          </span>
        );
    }
  };

  return (
    <div className="space-y-6 animate-fadeIn">
      {/* Page Title & Status */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
            Usuários
          </h1>
          <span className="text-xs font-bold px-3 py-1 rounded-full bg-blue-500/10 border border-blue-500/30 text-blue-400">
            {totalCount} Usuários
          </span>
        </div>

        {/* Live status pill */}
        <div className="flex items-center gap-2">
          <span className={`w-2.5 h-2.5 rounded-full ${isLive ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'}`} />
          <span className="text-xs font-medium text-slate-400">
            {isLive ? 'Sincronizado ao Vivo com Supabase' : 'Aguardando Execução do Script SQL no Supabase'}
          </span>
        </div>
      </div>

      {/* Banner de alerta se os dados reais ainda não foram ativados no Supabase */}
      {!isLive && (
        <div className="bg-[#121c38] border border-amber-500/30 p-4 sm:p-5 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-9 h-9 rounded-xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-400 shrink-0 mt-0.5">
              <span className="material-symbols-outlined text-xl">info</span>
            </div>
            <div>
              <p className="text-xs font-bold text-white">
                Os nomes abaixo a partir do 6 são temporários (Usuário 6, 7, etc.)
              </p>
              <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
                Para carregar a lista real com os <strong>118 e-mails cadastrados no seu Supabase</strong>, execute o script SQL rápido no seu painel Supabase.
              </p>
            </div>
          </div>
          <button
            onClick={() => setShowSqlModal(true)}
            className="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs shrink-0 transition flex items-center gap-2 shadow-lg shadow-amber-500/10"
          >
            <span className="material-symbols-outlined text-base">code</span>
            <span>Copiar Script SQL</span>
          </button>
        </div>
      )}

      {/* Main Container with Scrollable Table */}
      <div className="bg-[#0c142b] border border-[#172445] rounded-2xl overflow-hidden shadow-sm flex flex-col">
        {/* Table Header Bar with Search & Filters */}
        <div className="p-5 sm:p-6 border-b border-[#172445] flex flex-col sm:flex-row sm:items-center justify-between gap-4 shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-bold text-white tracking-tight">
              Gerenciar Usuários
            </h2>
            <span className="text-xs text-slate-400 font-medium">
              ({users.filter(matchesStatusFilter).length} exibidos)
            </span>

            {/* Abas Rápidas de Filtro */}
            <div className="flex items-center gap-1 ml-0 sm:ml-4 bg-[#070d1e] p-1 rounded-xl border border-[#172445] flex-wrap">
              <button
                onClick={() => setStatusFilter('all')}
                className={`px-3 py-1 rounded-lg text-xs font-bold transition ${
                  statusFilter === 'all'
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Todos ({users.length})
              </button>
              <button
                onClick={() => setStatusFilter('Ativo')}
                className={`px-3 py-1 rounded-lg text-xs font-bold transition flex items-center gap-1.5 ${
                  statusFilter === 'Ativo'
                    ? 'bg-emerald-600/30 text-emerald-300 border border-emerald-500/40 shadow-sm'
                    : 'text-slate-400 hover:text-emerald-400'
                }`}
              >
                <span className="w-2 h-2 rounded-full bg-emerald-400" />
                <span>Ativos ({users.filter(u => u.status === 'Ativo').length})</span>
              </button>
              <button
                onClick={() => setStatusFilter('Bloqueado')}
                className={`px-3 py-1 rounded-lg text-xs font-bold transition flex items-center gap-1.5 ${
                  statusFilter === 'Bloqueado'
                    ? 'bg-rose-600/30 text-rose-300 border border-rose-500/40 shadow-sm'
                    : 'text-slate-400 hover:text-rose-400'
                }`}
              >
                <span className="w-2 h-2 rounded-full bg-rose-500" />
                <span>Bloqueados ({users.filter(u => u.status === 'Bloqueado').length})</span>
              </button>
              <button
                onClick={() => setStatusFilter('Trial')}
                className={`px-3 py-1 rounded-lg text-xs font-bold transition flex items-center gap-1.5 ${
                  statusFilter === 'Trial'
                    ? 'bg-amber-500/30 text-amber-300 border border-amber-500/40 shadow-sm'
                    : 'text-slate-400 hover:text-amber-400'
                }`}
              >
                <span className="w-2 h-2 rounded-full bg-amber-400" />
                <span>Trial ({users.filter(u => u.planSubtitle?.includes('TRIAL')).length})</span>
              </button>
              <button
                onClick={() => setStatusFilter('promoPending')}
                className={`px-3 py-1 rounded-lg text-xs font-bold transition flex items-center gap-1.5 ${statusFilter === 'promoPending' ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40' : 'text-slate-400 hover:text-cyan-300'}`}
              >
                <span>Oferta pendente ({promoPendingCount})</span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {users.filter(u => u.status === 'Bloqueado' && u.email).length > 0 && (
              <button
                onClick={() => setShowBulkEmailModal(true)}
                className="px-3.5 py-2.5 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-300 hover:bg-amber-500/25 text-xs font-bold flex items-center gap-2 transition shrink-0"
                title="Enviar e-mail padrão para todos os usuários bloqueados"
              >
                <span className="material-symbols-outlined text-base">forward_to_inbox</span>
                <span>Aviso p/ Bloqueados ({users.filter(u => u.status === 'Bloqueado' && u.email).length})</span>
              </button>
            )}

            <div className="relative">
              <span className="material-symbols-outlined absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500 text-lg">
                search
              </span>
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar por nome, email ou telefone..."
                className="w-full sm:w-64 bg-[#070d1e] border border-[#172445] rounded-xl pl-10 pr-4 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-blue-500 transition"
              />
            </div>
          </div>
        </div>

        {/* Scrollable Table Container */}
        <div className="overflow-x-auto max-h-[620px] overflow-y-auto scrollbar-thin">
          <table className="w-full text-left border-collapse">
            <thead className="sticky top-0 z-10 bg-[#0a1126] border-b border-[#172445] shadow-sm">
              <tr>
                <th className="py-4 px-6 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Nome / Email
                </th>
                <th className="py-4 px-6 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Tipo
                </th>
                <th className="py-4 px-6 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Registro / Plano
                </th>
                <th className="py-4 px-6 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Status
                </th>
                <th className="py-4 px-6 text-[11px] font-bold uppercase tracking-wider text-slate-400 text-right">
                  Ações
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#172445]">
              {loading ? (
                <tr>
                  <td colSpan={5} className="py-16 text-center text-slate-400 text-xs">
                    <span className="material-symbols-outlined animate-spin text-2xl text-blue-500 mb-2">
                      progress_activity
                    </span>
                    <p>Carregando usuários do Supabase...</p>
                  </td>
                </tr>
              ) : users.filter(matchesStatusFilter).length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-16 text-center text-slate-400 text-xs">
                    Nenhum usuário encontrado com esse filtro.
                  </td>
                </tr>
              ) : (
                users
                  .filter(matchesStatusFilter)
                  .map((user) => (
                  <tr
                    key={user.id}
                    className="hover:bg-white/[0.02] transition-colors group"
                  >
                    {/* NOME / EMAIL */}
                    <td className="py-4 px-6">
                      <p className="text-sm font-bold text-white leading-tight">
                        {user.name}
                      </p>
                      <p className="text-xs text-slate-400 mt-0.5 font-mono">
                        {user.email}
                      </p>
                      <p className="text-xs text-slate-300 mt-1">
                        WhatsApp: {user.phone || 'não informado'}
                        {user.phone && (
                          <span className={`ml-2 text-[10px] font-semibold ${user.whatsappMarketingConsent ? 'text-emerald-400' : 'text-slate-500'}`}>
                            {user.whatsappMarketingConsent ? 'Aceitou ofertas' : 'Sem autorização'}
                          </span>
                        )}
                      </p>
                      {user.whatsappPromoSentAt && (
                        <p className="text-[10px] text-emerald-400 mt-1">
                          Oferta enviada em {new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(user.whatsappPromoSentAt))}
                        </p>
                      )}
                    </td>

                    {/* TIPO */}
                    <td className="py-4 px-6">
                      {getRoleBadge(user.role)}
                    </td>

                    {/* REGISTRO / PLANO */}
                    <td className="py-4 px-6">
                      <p className="text-xs font-semibold text-slate-200">
                        {user.plan}
                      </p>
                      {user.planSubtitle && (
                        <p className={`text-[10px] font-bold tracking-wider mt-0.5 ${
                          user.planSubtitle.includes('EXPIRADO')
                            ? 'text-rose-400'
                            : user.planSubtitle.includes('TRIAL')
                            ? 'text-amber-400'
                            : 'text-slate-400'
                        }`}>
                          {user.planSubtitle}
                        </p>
                      )}
                    </td>

                    {/* STATUS */}
                    <td className="py-4 px-6">
                      {user.status === 'Ativo' ? (
                        <div className="flex items-center gap-1.5 text-emerald-400 text-xs font-semibold">
                          <span className="material-symbols-outlined text-base">
                            check_circle
                          </span>
                          <span>Ativo</span>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1.5 text-rose-400 text-xs font-semibold">
                          <span className="material-symbols-outlined text-base">
                            block
                          </span>
                          <span>Bloqueado</span>
                        </div>
                      )}
                    </td>

                    {/* AÇÕES */}
                    <td className="py-4 px-6 text-right">
                      <div className="inline-flex items-center gap-2">
                        {/* Botão de Enviar E-mail de Oferta / Contato direto */}
                        {user.status === 'Bloqueado' && (
                          <a
                            href={`mailto:${user.email}?subject=${encodeURIComponent('Condição Especial para o Controle Mensal 🎁')}&body=${encodeURIComponent(
                              `Olá, ${user.name.split(' ')[0]}!\n\nNotamos que seu acesso ao Controle Mensal está bloqueado. Preparamos uma condição super especial para você continuar usando e organizando suas finanças!\n\nQualquer dúvida estou à disposição.\n\nAbraços,\nEquipe Controle Mensal`
                            )}`}
                            className="w-8 h-8 rounded-lg flex items-center justify-center text-amber-400 bg-amber-500/10 hover:bg-amber-500/20 transition"
                            title={`Enviar e-mail com oferta para ${user.email}`}
                          >
                            <span className="material-symbols-outlined text-lg">
                              mail
                            </span>
                          </a>
                        )}

                        {isPromoPending(user) && (
                          <a
                            href={`https://wa.me/${user.phone.replace(/\D/g, '')}?text=${encodeURIComponent(`Olá, ${user.name.split(' ')[0]}! Temos uma condição especial para você voltar a usar o Controle Mensal. Acesse https://controle-mensal.vercel.app para conferir.`)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="w-8 h-8 rounded-lg flex items-center justify-center text-emerald-400 bg-emerald-500/10 hover:bg-emerald-500/20 transition"
                            title={`Abrir WhatsApp de ${user.name}; autorizou receber ofertas`}
                            aria-label={`Abrir WhatsApp de ${user.name}`}
                          >
                            <span className="material-symbols-outlined text-lg">chat</span>
                          </a>
                        )}
                        {isPromoPending(user) && (
                          <button
                            onClick={() => handleMarkWhatsAppPromoSent(user)}
                            className="w-8 h-8 rounded-lg flex items-center justify-center text-cyan-300 bg-cyan-500/10 hover:bg-cyan-500/20 transition"
                            title="Marcar como enviada depois de enviar pelo WhatsApp"
                            aria-label={`Marcar oferta enviada para ${user.name}`}
                          >
                            <span className="material-symbols-outlined text-lg">mark_email_read</span>
                          </button>
                        )}

                        {/* Ativar Plano R$ 4,99 */}
                        <button
                          onClick={() => handleGrantSubscription(user)}
                          className="w-8 h-8 rounded-lg flex items-center justify-center text-blue-400 hover:text-blue-300 hover:bg-blue-500/10 transition"
                          title="Liberar / Ativar Plano Mensal R$ 4,99"
                        >
                          <span className="material-symbols-outlined text-lg">
                            credit_card
                          </span>
                        </button>

                        {/* Colocar / Voltar para Trial (30 dias) */}
                        <button
                          onClick={() => setActionUser({ user, action: 'trial' })}
                          className="w-8 h-8 rounded-lg flex items-center justify-center text-amber-400 hover:text-amber-300 hover:bg-amber-500/10 transition"
                          title="Colocar / Voltar para Trial (30 dias)"
                        >
                          <span className="material-symbols-outlined text-lg">
                            hourglass_top
                          </span>
                        </button>

                        {/* Ativar/Desbloquear */}
                        <button
                          onClick={() => handleToggleStatus(user)}
                          className={`w-8 h-8 rounded-lg flex items-center justify-center transition ${
                            user.status === 'Ativo'
                              ? 'text-slate-500 hover:text-emerald-400 hover:bg-emerald-500/10'
                              : 'text-emerald-400 bg-emerald-500/10 hover:bg-emerald-500/20'
                          }`}
                          title={user.status === 'Ativo' ? 'Usuário já ativo' : 'Desbloquear usuário'}
                        >
                          <span className="material-symbols-outlined text-lg">
                            check_circle
                          </span>
                        </button>

                        {/* Bloquear */}
                        <button
                          onClick={() => handleToggleStatus(user)}
                          className={`w-8 h-8 rounded-lg flex items-center justify-center transition ${
                            user.status === 'Bloqueado'
                              ? 'text-rose-400 bg-rose-500/10'
                              : 'text-slate-400 hover:text-amber-400 hover:bg-amber-500/10'
                          }`}
                          title="Bloquear usuário"
                        >
                          <span className="material-symbols-outlined text-lg">
                            block
                          </span>
                        </button>

                        {/* Excluir */}
                        <button
                          onClick={() => setActionUser({ user, action: 'delete' })}
                          className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition"
                          title="Excluir usuário"
                        >
                          <span className="material-symbols-outlined text-lg">
                            delete
                          </span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Toast Notification */}
      {toast && (
        <div className={`fixed bottom-6 left-1/2 -translate-x-1/2 z-[60] px-5 py-3 rounded-2xl shadow-2xl text-sm font-semibold flex items-center gap-3 transition-all animate-fadeIn ${
          toast.type === 'error'
            ? 'bg-rose-600 text-white border border-rose-500/50'
            : 'bg-emerald-600 text-white border border-emerald-500/50'
        }`}>
          <span className="material-symbols-outlined text-lg">
            {toast.type === 'error' ? 'error' : 'check_circle'}
          </span>
          {toast.msg}
        </div>
      )}

      {/* Modal de Ativar Plano / Cortesia */}
      {grantModal && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#0d162f] border border-[#1d2a4e] rounded-2xl max-w-md w-full p-6 space-y-5 shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#1d2a4e] pb-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center text-blue-400">
                  <span className="material-symbols-outlined text-xl">card_giftcard</span>
                </div>
                <div>
                  <h3 className="text-base font-bold text-white">Ativar Plano / Cortesia</h3>
                  <p className="text-xs text-slate-400 mt-0.5">Liberar acesso por período determinado</p>
                </div>
              </div>
              <button onClick={() => setGrantModal(null)} className="text-slate-400 hover:text-white transition">
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>

            <div className="bg-[#070c1a] border border-[#152140] rounded-xl p-4">
              <p className="text-sm font-bold text-white">{grantModal.user.name}</p>
              <p className="text-xs text-slate-400 font-mono mt-0.5">{grantModal.user.email}</p>
            </div>

            <div>
              <p className="text-xs font-bold text-slate-300 mb-2 uppercase tracking-wider">Duração da cortesia</p>
              <div className="flex items-center gap-2">
                {[7, 15, 30, 60, 90].map(d => (
                  <button
                    key={d}
                    onClick={() => setGrantModal(prev => prev ? { ...prev, days: d } : null)}
                    className={`flex-1 py-2 rounded-xl text-xs font-bold transition border ${
                      grantModal.days === d
                        ? 'bg-blue-600 text-white border-blue-500 shadow-md shadow-blue-600/30'
                        : 'bg-[#070c1a] text-slate-400 border-[#172445] hover:border-blue-500/40 hover:text-white'
                    }`}
                  >
                    {d}d
                  </button>
                ))}
              </div>
            </div>

            <div className="bg-blue-500/5 border border-blue-500/20 rounded-xl p-3 text-xs text-slate-300 leading-relaxed">
              Plano <strong className="text-white">Mensal R$ 4,99</strong> será ativado por{' '}
              <strong className="text-blue-300">{grantModal.days} dias</strong> para{' '}
              <strong className="text-white">{grantModal.user.name.split(' ')[0]}</strong>.
            </div>

            <div className="flex items-center justify-end gap-3">
              <button
                onClick={() => setGrantModal(null)}
                className="px-4 py-2 rounded-xl bg-white/5 text-slate-300 hover:text-white text-xs font-semibold transition"
              >
                Cancelar
              </button>
              <button
                onClick={handleConfirmGrant}
                disabled={grantLoading}
                className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold transition shadow-md shadow-blue-600/30 flex items-center gap-2 disabled:opacity-60"
              >
                {grantLoading ? (
                  <span className="material-symbols-outlined text-sm animate-spin">progress_activity</span>
                ) : (
                  <span className="material-symbols-outlined text-sm">check</span>
                )}
                {grantLoading ? 'Ativando...' : 'Confirmar Ativação'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Aviso por E-mail para Bloqueados */}
      {showBulkEmailModal && (() => {
        const blockedEmails = Array.from(
          new Set(
            users
              .filter(u => u.status === 'Bloqueado' && u.email && u.email.includes('@'))
              .map(u => u.email.trim())
          )
        );
        const emailsString = blockedEmails.join(', ');
        const gmailUrl = `https://mail.google.com/mail/?view=cm&fs=1&bcc=${encodeURIComponent(emailsString)}&su=${encodeURIComponent(bulkSubject)}&body=${encodeURIComponent(bulkBody)}`;

        return (
          <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-[#0d162f] border border-[#1d2a4e] rounded-2xl max-w-xl w-full p-6 space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto">
              <div className="flex items-center justify-between border-b border-[#1d2a4e] pb-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-400">
                    <span className="material-symbols-outlined text-xl">forward_to_inbox</span>
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-white">Aviso para Usuários Bloqueados</h3>
                    <p className="text-xs text-slate-400 mt-0.5">
                      {blockedEmails.length} destinatários em Cópia Oculta (CCO)
                    </p>
                  </div>
                </div>
                <button onClick={() => setShowBulkEmailModal(false)} className="text-slate-400 hover:text-white transition">
                  <span className="material-symbols-outlined">close</span>
                </button>
              </div>

              <div className="bg-blue-500/10 border border-blue-500/20 rounded-xl p-3 text-xs text-blue-200 leading-relaxed">
                Dica: Antes de clicar em <strong>Abrir no Gmail</strong>, certifique-se de estar logado na conta{' '}
                <strong className="text-white">suporte.controle.mensal.app@gmail.com</strong> no navegador para não expor seu e-mail pessoal.
              </div>

              <div className="space-y-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-1">
                    Assunto do E-mail
                  </label>
                  <input
                    type="text"
                    value={bulkSubject}
                    onChange={(e) => setBulkSubject(e.target.value)}
                    className="w-full bg-[#070c1a] border border-[#172445] rounded-xl px-3.5 py-2.5 text-xs text-white focus:outline-none focus:border-blue-500"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-1">
                    Mensagem Padrão
                  </label>
                  <textarea
                    rows={7}
                    value={bulkBody}
                    onChange={(e) => setBulkBody(e.target.value)}
                    className="w-full bg-[#070c1a] border border-[#172445] rounded-xl px-3.5 py-2.5 text-xs text-white focus:outline-none focus:border-blue-500 leading-relaxed"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
                <button
                  onClick={() => {
                    navigator.clipboard.writeText(emailsString);
                    showToast(`📋 ${blockedEmails.length} e-mails copiados para o CCO!`);
                  }}
                  className="px-4 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 text-slate-200 text-xs font-semibold flex items-center gap-2 transition"
                >
                  <span className="material-symbols-outlined text-sm">content_copy</span>
                  <span>Copiar E-mails (CCO)</span>
                </button>

                <a
                  href={gmailUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setShowBulkEmailModal(false)}
                  className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold flex items-center gap-2 transition shadow-lg shadow-amber-500/20"
                >
                  <span className="material-symbols-outlined text-sm">mail</span>
                  <span>Abrir no Gmail (CCO)</span>
                </a>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Confirmation Modal */}
      {actionUser && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#0d162f] border border-[#1d2a4e] rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <h3 className="text-lg font-bold text-white">
              {actionUser.action === 'delete'
                ? 'Excluir Usuário?'
                : actionUser.action === 'trial'
                ? 'Voltar Usuário para Trial?'
                : 'Alterar Status do Usuário?'}
            </h3>
            <p className="text-xs text-slate-300 leading-relaxed">
              {actionUser.action === 'delete' ? (
                <>Tem certeza de que deseja excluir o usuário <strong>{actionUser.user.name}</strong> ({actionUser.user.email})?</>
              ) : actionUser.action === 'trial' ? (
                <>Deseja colocar <strong>{actionUser.user.name}</strong> ({actionUser.user.email}) em <strong>Trial por 30 dias</strong>?</>
              ) : (
                <>Deseja alterar o status de <strong>{actionUser.user.name}</strong> para <strong>{actionUser.user.status === 'Ativo' ? 'Bloqueado' : 'Ativo'}</strong>?</>
              )}
            </p>

            <div className="flex items-center justify-end gap-3 pt-3">
              <button
                onClick={() => setActionUser(null)}
                className="px-4 py-2 rounded-xl bg-white/5 text-slate-300 hover:text-white text-xs font-semibold transition"
              >
                Cancelar
              </button>
              <button
                onClick={handleConfirmAction}
                className={`px-4 py-2 rounded-xl text-white text-xs font-semibold transition shadow-md ${
                  actionUser.action === 'delete'
                    ? 'bg-rose-600 hover:bg-rose-500 shadow-rose-600/30'
                    : 'bg-blue-600 hover:bg-blue-500 shadow-blue-600/30'
                }`}
              >
                Confirmar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SQL Script Modal */}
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
                Os 118 usuários do seu aplicativo estão cadastrados na tabela interna <strong>auth.users</strong> do Supabase. Para que o painel admin exiba os e-mails e nomes reais de cada um deles, basta rodar uma vez este script rápido:
              </p>
              <ol className="list-decimal list-inside space-y-1 text-slate-300 bg-[#070c1a] p-3 rounded-xl border border-white/5 font-medium">
                <li>Clique no botão azul abaixo <strong>"Copiar Script SQL"</strong>.</li>
                <li>Abra seu <strong>Supabase Dashboard</strong> &gt; menu lateral <strong>SQL Editor</strong>.</li>
                <li>Clique em <strong>New Query</strong>, cole o código e aperte <strong>Run</strong>.</li>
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

export default AdminUsers;
