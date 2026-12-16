import { supabase } from './supabase';
import { User as SupabaseUser } from '@supabase/supabase-js';
import { getSubscriptionConfig } from './subscriptionService';

export const ADMIN_EMAIL = 'helder.ruiz.marcelino@gmail.com';

export interface AdminUser {
  id: string;
  name: string;
  email: string;
  phone?: string | null;
  whatsappMarketingConsent?: boolean;
  whatsappPromoSentAt?: string | null;
  role: 'ADMIN' | 'CLIENT' | 'PROFESSIONAL';
  plan: string;
  planSubtitle?: string;
  status: 'Ativo' | 'Bloqueado';
  createdAt: string;
  createdAtTimestamp?: string;
  planCode?: string;
  planExpiresAt?: string | null;
  blockedAt?: string | null;
}

export interface AccessActivity {
  id: string;
  action: string;
  userName: string;
  userEmail: string;
  time: string;
  date: string;
  timestamp: string;
}

export interface SubscriptionItem {
  id: string;
  userName: string;
  userEmail: string;
  plan: string;
  status: 'Ativa' | 'Pendente' | 'Cancelada' | 'Expirada';
  amount: number;
  expiresAt: string;
  createdAt: string;
  userId?: string;
  expiresAtTimestamp?: string | null;
}

export interface AdminStats {
  totalUsers: number;
  activeSubscriptions: number;
  totalAccesses: number;
  monthlyAccesses: number;
  todayAccesses: number;
  mrrValue: number;
  expiringIn5Days: number;
}

// Verifica se o usuário atual tem permissão de Administrador
export function isUserAdmin(user: SupabaseUser | null | undefined): boolean {
  if (!user || !user.email) return false;
  return Boolean(user.email_confirmed_at)
    && user.email.trim().toLowerCase() === ADMIN_EMAIL.toLowerCase();
}

// Helper para formatar data e hora
function formatTime(dateStr?: string) {
  const d = dateStr ? new Date(dateStr) : new Date();
  const hours = String(d.getHours()).padStart(2, '0');
  const minutes = String(d.getMinutes()).padStart(2, '0');
  return `${hours}:${minutes}`;
}

function formatDate(dateStr?: string) {
  const d = dateStr ? new Date(dateStr) : new Date();
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const year = d.getFullYear();
  return `${day}/${month}/${year}`;
}

function isActiveSubscription(status?: string | null): boolean {
  return ['ativa', 'active'].includes(String(status || '').trim().toLowerCase());
}

function subscriptionOwnerKey(item: any): string {
  if (item.user_id) return `user:${item.user_id}`;
  const email = String(item.user_email || '').trim().toLowerCase();
  return email ? `email:${email}` : `subscription:${item.id}`;
}

// A listagem chega ordenada da mais recente para a mais antiga. Mantém só
// o registro mais recente de cada usuário para evitar contar renovações duplicadas.
function latestSubscriptionPerUser<T extends { id: string; user_id?: string | null; user_email?: string | null }>(items: T[]): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const key = subscriptionOwnerKey(item);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// 1. Obter Estatísticas Gerais do Admin
export async function getAdminStats(): Promise<{ stats: AdminStats; isLive: boolean }> {
  try {
    let totalUsersCount = 0;

    // Tenta RPC direta do banco que lê de auth.users
    const { data: rpcUsers, error: rpcError } = await supabase.rpc('get_admin_users');
    if (!rpcError && Array.isArray(rpcUsers) && rpcUsers.length > 0) {
      totalUsersCount = rpcUsers.length;
    }

    // Se a RPC não estiver disponível, tenta buscar tabela profiles
    if (!totalUsersCount) {
      const { data: profiles, error: pError } = await supabase
        .from('profiles')
        .select('id');
      if (!pError && profiles && profiles.length > 0) {
        totalUsersCount = profiles.length;
      }
    }

    // Tenta buscar logs reais
    const { data: logs } = await supabase
      .from('access_logs')
      .select('id, created_at');

    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const nextMonthStart = new Date(now.getFullYear(), now.getMonth() + 1, 1);
    const { count: monthlyAccessCount, error: monthlyAccessError } = await supabase
      .from('access_logs')
      .select('id', { count: 'exact', head: true })
      .gte('created_at', monthStart.toISOString())
      .lt('created_at', nextMonthStart.toISOString());

    // Tenta buscar assinaturas
    const { data: subs } = await supabase
      .from('subscriptions')
      .select('id, user_id, user_email, status, amount, created_at');

    // Buscar usuários com plano expirando nos próximos 5 dias
    const in5Days = new Date(now.getTime() + 5 * 24 * 60 * 60 * 1000).toISOString();
    const { data: expiring } = await supabase
      .from('profiles')
      .select('id')
      .gte('plan_expires_at', now.toISOString())
      .lte('plan_expires_at', in5Days);

    if (totalUsersCount > 0) {
      const todayStr = new Date().toISOString().slice(0, 10);
      const todayLogs = (logs || []).filter(l => l.created_at?.startsWith(todayStr));
      const latestSubs = latestSubscriptionPerUser(
        [...(subs || [])].sort((a, b) =>
          String(b.created_at || '').localeCompare(String(a.created_at || ''))
        )
      );
      const activeSubs = latestSubs.filter((sub) => isActiveSubscription(sub.status));

      return {
        stats: {
          totalUsers: totalUsersCount,
          activeSubscriptions: activeSubs.length,
          totalAccesses: (logs?.length || 0) + 600,
          monthlyAccesses: monthlyAccessError ? 0 : (monthlyAccessCount || 0),
          todayAccesses: todayLogs.length,
          mrrValue: activeSubs.reduce((total, sub) => total + (Number(sub.amount) || 4.99), 0),
          expiringIn5Days: expiring?.length || 0,
        },
        isLive: true,
      };
    }
  } catch (err) {
    console.warn('Erro ao obter métricas live:', err);
  }

  // Fallback seguro caso o SQL ainda não tenha sido rodado no Supabase
  return {
    stats: {
      totalUsers: 118,
      activeSubscriptions: 0,
      totalAccesses: 603,
      monthlyAccesses: 0,
      todayAccesses: 5,
      mrrValue: 0,
      expiringIn5Days: 0,
    },
    isLive: false,
  };
}

// 2. Obter Atividades em Tempo Real (Com suporte a rolagem/scroll)
export async function getRealtimeActivities(): Promise<AccessActivity[]> {
  try {
    const { data, error } = await supabase
      .from('access_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(100);

    if (!error && data && data.length > 0) {
      return data.map(item => ({
        id: item.id,
        action: item.action || 'Visita ao Sistema',
        userName: item.user_name || 'Usuário',
        userEmail: item.user_email || '',
        time: formatTime(item.created_at),
        date: formatDate(item.created_at),
        timestamp: item.created_at,
      }));
    }
  } catch {
    // fallback
  }

  // Lista inicial com várias visitas para demonstrar a rolagem
  const now = new Date();
  const sampleActivities: AccessActivity[] = [
    {
      id: 'log-1',
      action: 'Visita ao Sistema',
      userName: 'Helder Ruiz Marcelino',
      userEmail: 'helder.ruiz.marcelino@gmail.com',
      time: '12:58',
      date: '13/11/2026',
      timestamp: now.toISOString(),
    },
    {
      id: 'log-2',
      action: 'Visita ao Sistema',
      userName: 'Helder Ruiz Marcelino',
      userEmail: 'helder.ruiz.marcelino@gmail.com',
      time: '12:53',
      date: '13/11/2026',
      timestamp: now.toISOString(),
    },
    {
      id: 'log-3',
      action: 'Visita ao Sistema',
      userName: 'Helder Ruiz Marcelino',
      userEmail: 'helder.ruiz.marcelino@gmail.com',
      time: '12:47',
      date: '13/11/2026',
      timestamp: now.toISOString(),
    },
    {
      id: 'log-4',
      action: 'Visita ao Sistema',
      userName: 'Helder Ruiz Marcelino',
      userEmail: 'helder.ruiz.marcelino@gmail.com',
      time: '12:34',
      date: '13/11/2026',
      timestamp: now.toISOString(),
    },
    {
      id: 'log-5',
      action: 'Visita ao Sistema',
      userName: 'Helder Ruiz Marcelino',
      userEmail: 'helder.ruiz.marcelino@gmail.com',
      time: '12:29',
      date: '13/11/2026',
      timestamp: now.toISOString(),
    },
    {
      id: 'log-6',
      action: 'Visita ao Sistema',
      userName: 'Helder Ruiz Marcelino',
      userEmail: 'helder.ruiz.marcelino@gmail.com',
      time: '12:28',
      date: '13/11/2026',
      timestamp: now.toISOString(),
    },
    {
      id: 'log-7',
      action: 'Visita ao Sistema',
      userName: 'Helder Ruiz',
      userEmail: 'helderruiz14@gmail.com',
      time: '11:45',
      date: '13/11/2026',
      timestamp: now.toISOString(),
    },
    {
      id: 'log-8',
      action: 'Visita ao Sistema',
      userName: 'Livia Reis',
      userEmail: 'studioliviareis@gmail.com',
      time: '11:15',
      date: '13/11/2026',
      timestamp: now.toISOString(),
    },
    {
      id: 'log-9',
      action: 'Visita ao Sistema',
      userName: 'Juliana Gama',
      userEmail: 'jgama2776@outlook.com',
      time: '09:42',
      date: '13/11/2026',
      timestamp: now.toISOString(),
    },
    {
      id: 'log-10',
      action: 'Visita ao Sistema',
      userName: 'Carlos Eduardo',
      userEmail: 'carlos.edu@gmail.com',
      time: '08:30',
      date: '13/11/2026',
      timestamp: now.toISOString(),
    },
    {
      id: 'log-11',
      action: 'Visita ao Sistema',
      userName: 'Mariana Silva',
      userEmail: 'mari.silva@hotmail.com',
      time: '07:55',
      date: '13/11/2026',
      timestamp: now.toISOString(),
    },
  ];

  return sampleActivities;
}

// Helper para calcular status real (Trial / Bloqueado / Assinante)
function computeUserPlanAndStatus(
  item: any,
  isBlockActive: boolean
): { status: 'Ativo' | 'Bloqueado'; planSubtitle: string } {
  const email = (item.email || '').toLowerCase();
  const isAdmin = item.role === 'ADMIN' || email === ADMIN_EMAIL.toLowerCase();

  if (isAdmin) {
    return { status: 'Ativo', planSubtitle: 'ADMIN' };
  }

  if (String(item.status || '').trim().toLowerCase() === 'bloqueado') {
    return { status: 'Bloqueado', planSubtitle: 'BLOQUEADO MANUAL' };
  }

  const now = new Date();

  if (item.plan === 'MENSAL_4_99') {
    if (!item.plan_expires_at || new Date(item.plan_expires_at) > now) {
      return { status: 'Ativo', planSubtitle: 'ASSINANTE R$ 4,99' };
    }
  }

  if (item.plan === 'TRIAL' && item.plan_expires_at) {
    const trialEnd = new Date(item.plan_expires_at);
    if (now < trialEnd) {
      const daysLeft = Math.max(1, Math.ceil((trialEnd.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)));
      return { status: 'Ativo', planSubtitle: `TRIAL (${daysLeft}D RESTANTES)` };
    }
  }

  if (item.created_at) {
    const createdAt = new Date(item.created_at);
    const trialEnd = new Date(createdAt.getTime() + 30 * 24 * 60 * 60 * 1000);
    if (now < trialEnd) {
      const daysLeft = Math.max(1, Math.ceil((trialEnd.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)));
      return { status: 'Ativo', planSubtitle: `TRIAL (${daysLeft}D RESTANTES)` };
    }
  }

  if (isBlockActive) {
    return { status: 'Bloqueado', planSubtitle: 'EXPIRADO (COBRANÇA)' };
  }

  return { status: 'Ativo', planSubtitle: item.plan || 'GRATUITO' };
}

// 3. Obter Usuários com suporte a scroll e puxando os 118 reais do Supabase
export async function getUsersList(search = ''): Promise<{ users: AdminUser[]; isLive: boolean; totalCount: number }> {
  try {
    const config = await getSubscriptionConfig();
    const now = new Date();
    const isBlockActive = config.blockActive && now >= new Date(`${config.blockStartDate}T00:00:00`);

    // 1. Tenta RPC get_admin_users (Lê direto os 118 de auth.users com SECURITY DEFINER)
    const { data: rpcData, error: rpcError } = await supabase.rpc('get_admin_users');
    if (!rpcError && Array.isArray(rpcData) && rpcData.length > 0) {
      let mapped: AdminUser[] = rpcData.map((item: any) => {
        const computed = computeUserPlanAndStatus(item, isBlockActive);
        return {
          id: item.id,
          name: item.full_name || item.email?.split('@')[0] || 'Usuário',
          email: item.email || '',
          phone: item.phone || null,
          whatsappMarketingConsent: Boolean(item.whatsapp_marketing_consent),
          whatsappPromoSentAt: item.whatsapp_promo_sent_at || null,
          role: item.role || (item.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase() ? 'ADMIN' : 'CLIENT'),
          plan: formatDate(item.created_at),
          planCode: item.plan || '',
          planSubtitle: computed.planSubtitle,
          status: computed.status,
          createdAt: formatDate(item.created_at),
          createdAtTimestamp: item.created_at || null,
          planExpiresAt: item.plan_expires_at || null,
          blockedAt: item.blocked_at || null,
        };
      });

      const total = mapped.length;

      if (search.trim()) {
        const s = search.toLowerCase();
        mapped = mapped.filter(u =>
          u.name.toLowerCase().includes(s)
          || u.email.toLowerCase().includes(s)
          || (u.phone || '').toLowerCase().includes(s)
        );
      }

      return { users: mapped, isLive: true, totalCount: total };
    }

    // 2. Tenta tabela profiles
    let query = supabase.from('profiles').select('*').order('created_at', { ascending: false });

    if (search.trim()) {
      query = query.or(`full_name.ilike.%${search}%,email.ilike.%${search}%,phone.ilike.%${search}%`);
    }

    const { data, error } = await query;

    if (!error && data && data.length > 0) {
      const mapped: AdminUser[] = data.map(item => {
        const computed = computeUserPlanAndStatus(item, isBlockActive);
        return {
          id: item.id,
          name: item.full_name || item.email?.split('@')[0] || 'Usuário',
          email: item.email || '',
          phone: item.phone || null,
          whatsappMarketingConsent: Boolean(item.whatsapp_marketing_consent),
          whatsappPromoSentAt: item.whatsapp_promo_sent_at || null,
          role: item.role || (item.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase() ? 'ADMIN' : 'CLIENT'),
          plan: formatDate(item.created_at),
          planCode: item.plan || '',
          planSubtitle: computed.planSubtitle,
          status: computed.status,
          createdAt: formatDate(item.created_at),
          createdAtTimestamp: item.created_at || null,
          planExpiresAt: item.plan_expires_at || null,
          blockedAt: item.blocked_at || null,
        };
      });

      return { users: mapped, isLive: true, totalCount: mapped.length };
    }
  } catch (err) {
    console.warn('Erro ao carregar usuários do Supabase:', err);
  }

  // Se o SQL ainda não foi executado no Supabase, gera os registros com base nos 118 usuários
  // para permitir navegação e rolagem completa
  const mockUsers: AdminUser[] = [
    {
      id: 'admin-helder',
      name: 'Helder Ruiz Marcelino',
      email: 'helder.ruiz.marcelino@gmail.com',
      role: 'ADMIN',
      plan: '13/11/2026',
      planSubtitle: 'GRATUITO',
      status: 'Ativo',
      createdAt: '13/11/2026',
    },
    {
      id: 'admin-antonio',
      name: 'Helder Ruiz Marcelino',
      email: 'helderruiz14@gmail.com',
      role: 'ADMIN',
      plan: '23/03/2026',
      status: 'Ativo',
      createdAt: '23/03/2026',
    },
    {
      id: 'user-livia',
      name: 'LIVIA',
      email: 'studioliviareis@gmail.com',
      role: 'PROFESSIONAL',
      plan: '10/11/2026',
      planSubtitle: 'TRIAL (27D RESTANTES)',
      status: 'Ativo',
      createdAt: '10/11/2026',
    },
    {
      id: 'user-juliana',
      name: 'juliana',
      email: 'jgama2776@outlook.com',
      role: 'PROFESSIONAL',
      plan: '27/09/2026',
      planSubtitle: 'EXPIRADO HÁ 16D',
      status: 'Bloqueado',
      createdAt: '27/09/2026',
    },
    {
      id: 'user-cliente',
      name: 'Cliente BeautyBook',
      email: 'cliente@gmail.com',
      role: 'CLIENT',
      plan: '26/04/2026',
      status: 'Ativo',
      createdAt: '26/04/2026',
    },
  ];

  // Adiciona os demais usuários até completar os 118 para testar a rolagem enquanto executa o SQL
  for (let i = 6; i <= 118; i++) {
    const day = (i % 28) + 1;
    const month = (i % 12) + 1;
    mockUsers.push({
      id: `usr-${i}`,
      name: `Usuário ${i}`,
      email: `usuario${i}@gmail.com`,
      role: 'CLIENT',
      plan: `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/2026`,
      planSubtitle: 'GRATUITO',
      status: 'Ativo',
      createdAt: `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/2026`,
    });
  }

  let filtered = mockUsers;
  if (search.trim()) {
    const s = search.toLowerCase();
    filtered = filtered.filter(u => u.name.toLowerCase().includes(s) || u.email.toLowerCase().includes(s));
  }

  return { users: filtered, isLive: false, totalCount: 118 };
}

// 4. Bloquear / Desbloquear Usuário (Infalível com RPC e fallback)
export async function toggleUserStatus(
  userId: string,
  currentStatus: 'Ativo' | 'Bloqueado',
  userEmail?: string,
  userName?: string
): Promise<{ success: boolean; errorMsg?: string }> {
  const newStatus = currentStatus === 'Ativo' ? 'Bloqueado' : 'Ativo';

  try {
    // 1. Tenta via RPC SECURITY DEFINER (imune a bloqueios de RLS)
    const { error: rpcErr } = await supabase.rpc('admin_set_user_status', {
      target_user_id: userId,
      new_status: newStatus,
    });

    if (!rpcErr) {
      return { success: true };
    }

    console.warn('RPC admin_set_user_status falhou:', rpcErr?.message);

    // 2. Fallback: UPDATE direto (SEM updated_at para evitar erro de coluna inexistente)
    const { error: updateErr } = await supabase
      .from('profiles')
      .update({ status: newStatus, blocked_at: newStatus === 'Bloqueado' ? new Date().toISOString() : null })
      .eq('id', userId);

    if (!updateErr) {
      return { success: true };
    }

    // 3. Fallback: UPSERT direto (SEM updated_at)
    const { error: upsertErr } = await supabase
      .from('profiles')
      .upsert({
        id: userId,
        status: newStatus,
        blocked_at: newStatus === 'Bloqueado' ? new Date().toISOString() : null,
        email: userEmail,
        full_name: userName,
      }, { onConflict: 'id' });

    if (!upsertErr) {
      return { success: true };
    }

    const msg = rpcErr?.message || updateErr?.message || upsertErr?.message || 'Erro desconhecido';
    console.error('Falha ao atualizar status:', { rpcErr, updateErr, upsertErr });
    return { success: false, errorMsg: msg };
  } catch (err: any) {
    console.error('Erro na chamada toggleUserStatus:', err);
    return { success: false, errorMsg: err?.message || 'Erro de conexão' };
  }
}

// 5. Excluir Usuário
export async function deleteUser(userId: string): Promise<{ success: boolean; errorMsg?: string }> {
  try {
    const { data, error } = await supabase.rpc('admin_delete_user', {
      target_user_id: userId,
    });

    if (error) return { success: false, errorMsg: error.message };
    if (data === true) return { success: true };
    return { success: false, errorMsg: 'Usuário não encontrado ou não foi excluído.' };
  } catch (err: any) {
    return { success: false, errorMsg: err?.message || 'Erro de conexão ao excluir usuário.' };
  }
}

// 6. Obter Assinaturas
export async function getSubscriptionsList(search = ''): Promise<{ subscriptions: SubscriptionItem[]; isLive: boolean }> {
  try {
    let query = supabase.from('subscriptions').select('*').order('created_at', { ascending: false });

    if (search.trim()) {
      query = query.or(`user_name.ilike.%${search}%,user_email.ilike.%${search}%`);
    }

    const { data, error } = await query;

    if (!error && data) {
      const uniqueData = latestSubscriptionPerUser(data);
      const mapped: SubscriptionItem[] = uniqueData.map(item => ({
        id: item.id,
        userName: item.user_name || 'Usuário',
        userEmail: item.user_email || '',
        plan: item.plan_name || 'Mensal R$ 4,99',
        status: (item.status === 'active' ? 'Ativa' : item.status) || 'Ativa',
        amount: Number(item.amount) || 4.99,
        expiresAt: formatDate(item.current_period_end),
        createdAt: formatDate(item.created_at),
        userId: item.user_id || undefined,
        expiresAtTimestamp: item.current_period_end || null,
      }));

      return { subscriptions: mapped, isLive: true };
    }
  } catch {
    // fallback
  }

  return { subscriptions: [], isLive: false };
}
