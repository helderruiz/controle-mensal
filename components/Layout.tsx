
import React, { useEffect, useState } from 'react';
import { Outlet, NavLink, useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';

interface LayoutProps {
  showPhoneReminder?: boolean;
}

const navItems = [
  { to: '/', label: 'Painel', icon: 'dashboard' },
  { to: '/reports', label: 'Relatórios', icon: 'assessment' },
  { to: '/transactions', label: 'Extrato', icon: 'receipt_long' },
  { to: '/profile', label: 'Perfil', icon: 'person' },
];

const Layout: React.FC<LayoutProps> = ({ showPhoneReminder = true }) => {
  const navigate = useNavigate();
  const [needsContactUpdate, setNeedsContactUpdate] = useState(false);

  useEffect(() => {
    let active = true;
    const loadContactStatus = async () => {
      if (!showPhoneReminder) {
        setNeedsContactUpdate(false);
        return;
      }
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      const { data, error } = await supabase
        .from('profiles')
        .select('phone')
        .eq('id', user.id)
        .maybeSingle();
      if (active && !error) setNeedsContactUpdate(!data?.phone);
    };

    const handleContactUpdated = (event: Event) => {
      const detail = (event as CustomEvent<{ phone?: string | null }>).detail;
      setNeedsContactUpdate(!detail?.phone);
    };

    void loadContactStatus();
    window.addEventListener('whatsapp-contact-updated', handleContactUpdated);
    return () => {
      active = false;
      window.removeEventListener('whatsapp-contact-updated', handleContactUpdated);
    };
  }, [showPhoneReminder]);

  return (
    <div className="flex flex-col min-h-screen">
      <main className="flex-1">
        <Outlet />
      </main>

      <nav className="fixed bottom-0 left-0 right-0 bg-white/80 dark:bg-slate-900/80 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 px-6 py-3 flex justify-between items-center z-50">
        {/* Primeiros 2 itens */}
        {navItems.slice(0, 2).map(item => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.to === '/'}
            className={({ isActive }) =>
              `flex flex-col items-center space-y-1 transition-colors ${isActive ? 'text-primary' : 'text-slate-600 dark:text-slate-300'}`
            }
          >
            <span className="material-symbols-outlined">{item.icon}</span>
            <span className="text-[10px] font-bold">{item.label}</span>
          </NavLink>
        ))}

        {/* Botão central de nova transação */}
        <div className="-mt-8">
          <button
            aria-label="Nova transação"
            onClick={() => navigate('/transaction/new')}
            className="ios-gradient p-4 rounded-full shadow-lg border-4 border-background-light dark:border-background-dark text-white active:scale-95 transition-transform"
          >
            <span className="material-symbols-outlined text-2xl">add</span>
          </button>
        </div>

        {/* Últimos 2 itens */}
        {navItems.slice(2).map(item => (
          <NavLink
            key={item.to}
            to={item.to}
            state={item.to === '/profile' && needsContactUpdate ? { highlightWhatsAppContact: true } : undefined}
            className={({ isActive }) =>
              `flex flex-col items-center space-y-1 transition-colors ${isActive ? 'text-primary' : 'text-slate-600 dark:text-slate-300'}`
            }
          >
            <span className="relative flex flex-col items-center">
              <span className={`material-symbols-outlined ${item.to === '/profile' && (needsContactUpdate || !localStorage.getItem('cm_seen_privacy_v1')) ? 'animate-pulse text-primary' : ''}`}>
                {item.icon}
              </span>
              {item.to === '/profile' && (needsContactUpdate || !localStorage.getItem('cm_seen_privacy_v1')) && (
                <span className="absolute -top-8 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-blue-600 px-2.5 py-1 text-[10px] font-bold text-white shadow-lg animate-bounce">
                  Atualize
                </span>
              )}
            </span>
            <span className="text-[10px] font-bold">{item.label}</span>
          </NavLink>
        ))}
      </nav>

      {/* Light/Dark mode toggle refined */}
      <button
        aria-label="Alternar modo claro e escuro"
        className="fixed top-3 right-3 bg-white/10 backdrop-blur-md w-9 h-9 flex items-center justify-center rounded-full text-white/90 shadow-sm z-50 active:scale-90 transition-all border border-white/10"
        onClick={() => document.documentElement.classList.toggle('dark')}
      >
        <span className="material-symbols-outlined text-[18px]">dark_mode</span>
      </button>
    </div>
  );
};

export default Layout;
