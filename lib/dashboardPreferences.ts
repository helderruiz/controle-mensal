import { supabase } from './supabase';

export interface DashboardPreferences {
  browserAccess: boolean;
  dailyStreak: boolean;
  spendingInsight: boolean;
  monthlyGoal: boolean;
}

export const DEFAULT_DASHBOARD_PREFERENCES: DashboardPreferences = {
  browserAccess: true,
  dailyStreak: true,
  spendingInsight: true,
  monthlyGoal: true,
};

export async function getDashboardPreferences(userId: string): Promise<DashboardPreferences> {
  const { data, error } = await supabase
    .from('user_dashboard_preferences')
    .select('preferences')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw error;
  return { ...DEFAULT_DASHBOARD_PREFERENCES, ...(data?.preferences ?? {}) };
}

export async function saveDashboardPreferences(
  userId: string,
  preferences: DashboardPreferences,
): Promise<void> {
  const { error } = await supabase.from('user_dashboard_preferences').upsert({
    user_id: userId,
    preferences,
    updated_at: new Date().toISOString(),
  }, { onConflict: 'user_id' });
  if (error) throw error;
}
