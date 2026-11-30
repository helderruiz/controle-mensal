import React from 'react';

interface PaymentSuccessModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const PaymentSuccessModal: React.FC<PaymentSuccessModalProps> = ({ isOpen, onClose }) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[10000] bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto animate-fadeIn">
      <div className="bg-[#0b132b] border border-emerald-500/40 rounded-3xl max-w-sm w-full p-6 text-white shadow-2xl relative overflow-hidden text-center my-auto">
        {/* Brilho de fundo */}
        <div className="absolute -top-12 -right-12 w-28 h-28 bg-emerald-500/20 rounded-full blur-2xl pointer-events-none" />

        <div className="w-14 h-14 rounded-2xl bg-gradient-to-tr from-emerald-500 to-teal-400 mx-auto flex items-center justify-center shadow-lg shadow-emerald-500/30 mb-4 border border-white/20">
          <span className="material-symbols-outlined text-3xl font-black text-white">check_circle</span>
        </div>

        <h3 className="text-xl font-black text-white tracking-tight font-display mb-2">
          Pagamento Aprovado!
        </h3>

        <p className="text-xs text-slate-300 leading-relaxed mb-6">
          Seu pagamento foi confirmado. Se o acesso continuar bloqueado após alguns instantes, use o botão <strong className="text-emerald-400">"Já realizei o pagamento / Atualizar"</strong>.
        </p>

        <button
          type="button"
          onClick={onClose}
          className="w-full py-3.5 px-4 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-sm shadow-xl shadow-emerald-600/30 active:scale-[0.98] transition-all"
        >
          Entendi, continuar
        </button>
      </div>
    </div>
  );
};

export default PaymentSuccessModal;
