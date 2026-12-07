import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';

const ContactUpdatePrompt: React.FC = () => {
  const navigate = useNavigate();
  const [showPrompt, setShowPrompt] = useState(false);

  useEffect(() => {
    let active = true;
    void (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      const { data, error } = await supabase
        .from('profiles')
        .select('phone')
        .eq('id', user.id)
        .maybeSingle();
      if (active && !error) setShowPrompt(!data?.phone);
    })();
    return () => { active = false; };
  }, []);

  if (!showPrompt) return null;

  return (
    <div className="mt-4 flex items-center justify-between gap-3 rounded-2xl border border-blue-200/70 bg-blue-50/70 px-4 py-3 dark:border-blue-400/15 dark:bg-blue-500/5">
      <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
        Complete seu cadastro com um telefone para contato.
      </p>
      <button
        type="button"
        onClick={() => navigate('/profile', { state: { highlightWhatsAppContact: true } })}
        className="shrink-0 rounded-lg px-2.5 py-1.5 text-xs font-bold text-primary hover:bg-blue-500/10 dark:text-blue-300"
      >
        Atualizar
      </button>
    </div>
  );
};

export default ContactUpdatePrompt;
