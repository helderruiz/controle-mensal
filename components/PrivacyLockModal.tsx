import React, { useState, useEffect } from 'react';
import {
  getPrivacyLockSettings,
  verifyBiometricCredential,
} from '../lib/privacyLock';
import { supabase } from '../lib/supabase';

interface PrivacyLockModalProps {
  onUnlock: () => void;
}

const PrivacyLockModal: React.FC<PrivacyLockModalProps> = ({ onUnlock }) => {
  const [pin, setPin] = useState('');
  const [error, setError] = useState(false);
  const settings = getPrivacyLockSettings();

  const tryBiometrics = async () => {
    if (!settings.useBiometrics || !settings.credentialId) return;
    const ok = await verifyBiometricCredential(settings.credentialId);
    if (ok) onUnlock();
  };

  useEffect(() => {
    void tryBiometrics();
  }, []);

  const handleDigit = (digit: string) => {
    if (pin.length >= 4) return;
    const next = pin + digit;
    setPin(next);
    setError(false);

    if (next.length === 4) {
      if (next === settings.pin) {
        onUnlock();
      } else {
        setError(true);
        setTimeout(() => {
          setPin('');
          setError(false);
        }, 600);
      }
    }
  };

  const handleBackspace = () => {
    setPin(prev => prev.slice(0, -1));
    setError(false);
  };

  const handleLogout = async () => {
    await supabase.auth.signOut();
    window.location.href = '/#/login';
    window.location.reload();
  };

  return (
    <div className="fixed inset-0 z-[1000] bg-slate-950 text-white flex flex-col items-center justify-between py-12 px-6 select-none">
      <div className="flex flex-col items-center text-center mt-4">
        <div className="w-16 h-16 rounded-2xl ios-gradient flex items-center justify-center shadow-lg shadow-blue-600/30 mb-4">
          <span className="material-symbols-outlined text-3xl text-white">lock</span>
        </div>
        <h2 className="text-xl font-extrabold tracking-tight">Controle Mensal</h2>
        <p className="text-xs text-slate-400 mt-1">
          {error ? 'PIN incorreto. Tente novamente.' : 'Digite seu PIN de 4 dígitos para acessar'}
        </p>

        {/* 4-dot PIN indicator */}
        <div className={`flex items-center gap-4 mt-7 ${error ? 'animate-bounce' : ''}`}>
          {[0, 1, 2, 3].map(idx => (
            <div
              key={idx}
              className={`w-3.5 h-3.5 rounded-full transition-all ${
                error
                  ? 'bg-rose-500 scale-110'
                  : idx < pin.length
                  ? 'bg-blue-500 scale-110'
                  : 'bg-slate-700'
              }`}
            />
          ))}
        </div>
      </div>

      {/* Numeric Keypad */}
      <div className="w-full max-w-[280px] grid grid-cols-3 gap-4 my-auto">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(d => (
          <button
            key={d}
            type="button"
            onClick={() => handleDigit(d)}
            className="h-16 rounded-2xl bg-white/[0.06] hover:bg-white/[0.12] active:scale-95 text-2xl font-bold transition flex items-center justify-center"
          >
            {d}
          </button>
        ))}

        {settings.useBiometrics && settings.credentialId ? (
          <button
            type="button"
            onClick={tryBiometrics}
            className="h-16 rounded-2xl bg-blue-600/20 hover:bg-blue-600/30 active:scale-95 text-blue-400 transition flex items-center justify-center"
            title="Usar Digital / FaceID"
          >
            <span className="material-symbols-outlined text-2xl">fingerprint</span>
          </button>
        ) : (
          <div />
        )}

        <button
          type="button"
          onClick={() => handleDigit('0')}
          className="h-16 rounded-2xl bg-white/[0.06] hover:bg-white/[0.12] active:scale-95 text-2xl font-bold transition flex items-center justify-center"
        >
          0
        </button>

        <button
          type="button"
          onClick={handleBackspace}
          className="h-16 rounded-2xl bg-white/[0.04] hover:bg-white/[0.1] active:scale-95 text-slate-300 transition flex items-center justify-center"
          title="Apagar"
        >
          <span className="material-symbols-outlined text-2xl">backspace</span>
        </button>
      </div>

      <button
        type="button"
        onClick={handleLogout}
        className="text-xs text-slate-500 hover:text-rose-400 transition"
      >
        Esqueci o PIN (Sair da conta)
      </button>
    </div>
  );
};

export default PrivacyLockModal;
