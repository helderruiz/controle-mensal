import React, { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';

interface WhatsAppContactEditorProps {
  onCancel: () => void;
  onSaved: (phone: string | null, consent: boolean, bonusGranted?: boolean) => void;
  dark?: boolean;
  blockedBonus?: boolean;
}

const WhatsAppContactEditor: React.FC<WhatsAppContactEditorProps> = ({ onCancel, onSaved, dark = false, blockedBonus = false }) => {
  const [phone, setPhone] = useState('');
  const [consent, setConsent] = useState(false);
  const [loadingProfile, setLoadingProfile] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const fieldClass = dark
    ? 'w-full rounded-xl border border-white/10 bg-[#070d1e] px-3 py-3 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500/50'
    : 'w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-3 text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30 dark:border-white/10 dark:bg-slate-900 dark:text-white';
  const helperClass = dark ? 'text-xs text-slate-300' : 'text-xs text-slate-600 dark:text-slate-300';

  useEffect(() => {
    let active = true;
    void (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        if (active) setLoadingProfile(false);
        return;
      }
      const { data } = await supabase
        .from('profiles')
        .select('phone, whatsapp_marketing_consent')
        .eq('id', user.id)
        .maybeSingle();
      if (active && data) {
        setPhone(data.phone || '');
        setConsent(Boolean(data.whatsapp_marketing_consent));
      }
      if (active) setLoadingProfile(false);
    })();
    return () => { active = false; };
  }, []);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');

    const digits = phone.replace(/\D/g, '');
    let digitsWithCountryCode = digits;
    if (phone && !phone.trim().startsWith('+') && !digits.startsWith('55')) {
      digitsWithCountryCode = `55${digits}`;
    }
    const normalizedPhone = phone ? `+${digitsWithCountryCode}` : null;

    if (normalizedPhone && !/^\+[1-9]\d{7,14}$/.test(normalizedPhone)) {
      setError('Informe um telefone válido com código do país. Exemplo: +55 11 99999-9999.');
      return;
    }
    if (consent && !normalizedPhone) {
      setError('Informe seu telefone para autorizar ofertas pelo WhatsApp.');
      return;
    }
    if (blockedBonus && !normalizedPhone) {
      setError('Informe seu telefone para receber os 7 dias grátis.');
      return;
    }

    setSaving(true);
    const { data: bonusGranted, error: saveError } = blockedBonus
      ? await supabase.rpc('claim_blocked_contact_bonus', {
          p_phone: normalizedPhone,
          p_marketing_consent: consent,
        })
      : await supabase.rpc('save_own_whatsapp_contact', {
          p_phone: normalizedPhone,
          p_marketing_consent: consent,
        });
    setSaving(false);

    if (saveError) {
      setError('Não foi possível salvar agora. Tente novamente em instantes.');
      return;
    }
    onSaved(normalizedPhone, consent, blockedBonus ? Boolean(bonusGranted) : false);
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div>
        <label htmlFor="whatsapp-contact-phone" className={`${helperClass} mb-1.5 block font-semibold`}>
          Telefone / WhatsApp
        </label>
        <input
          id="whatsapp-contact-phone"
          type="tel"
          autoComplete="tel"
          value={phone}
          onChange={event => setPhone(event.target.value)}
          placeholder="+55 (11) 99999-9999"
          className={fieldClass}
          disabled={loadingProfile || saving}
        />
      </div>

      <label className={`flex items-start gap-3 rounded-xl border p-3 text-xs leading-relaxed cursor-pointer ${dark ? 'border-white/10 text-slate-300' : 'border-slate-200 text-slate-600 dark:border-white/10 dark:text-slate-300'}`}>
        <input
          type="checkbox"
          checked={consent}
          onChange={event => setConsent(event.target.checked)}
          className="mt-0.5 h-4 w-4 shrink-0 accent-blue-600"
          disabled={loadingProfile || saving}
        />
        <span>Aceito receber pelo WhatsApp uma oferta promocional relacionada à assinatura caso meu período de teste termine ou meu acesso seja bloqueado. Posso cancelar quando quiser.</span>
      </label>

      {blockedBonus && (
        <p className={helperClass}>A autorização para receber ofertas é independente e não é necessária para ganhar os dias grátis.</p>
      )}

      <p className={helperClass}>
        Consulte a{' '}
        <a href="/politic_privacity.html" target="_blank" rel="noreferrer" className="underline underline-offset-2">
          Política de Privacidade
        </a>.
      </p>

      {error && <p role="alert" className="text-xs font-medium text-rose-500">{error}</p>}

      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} disabled={saving} className={`rounded-xl px-4 py-2.5 text-xs font-semibold ${dark ? 'bg-white/5 text-slate-300 hover:bg-white/10' : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-white/5 dark:text-slate-300'}`}>
          Cancelar
        </button>
        <button type="submit" disabled={loadingProfile || saving} className="rounded-xl bg-blue-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-blue-500 disabled:opacity-60">
          {loadingProfile ? 'Carregando...' : saving ? 'Salvando...' : 'Salvar'}
        </button>
      </div>
    </form>
  );
};

export default WhatsAppContactEditor;
