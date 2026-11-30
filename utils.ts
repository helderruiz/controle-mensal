import { Transaction } from './types';

/**
 * Converte uma string de data "YYYY-MM-DD" para um objeto Date
 * de forma segura, evitando deslocamentos de fuso horário.
 */
export const parseDateSafe = (dateString: string): Date => {
  const [year, month, day] = dateString.split('-').map(Number);
  // O mês no objeto Date é 0-indexado (0 = Janeiro, 1 = Fevereiro, ...)
  return new Date(year, month - 1, day);
};

/**
 * Filtra transações pelo mês e ano de uma data de referência.
 */
export const filterByMonth = (transactions: Transaction[], referenceDate: Date): Transaction[] => {
  return transactions.filter(t => {
    const tDate = parseDateSafe(t.date);
    return (
      tDate.getMonth() === referenceDate.getMonth() &&
      tDate.getFullYear() === referenceDate.getFullYear()
    );
  });
};

/**
 * Formata um número como moeda brasileira (R$).
 */
export const formatBRL = (value: number): string =>
  value.toLocaleString('pt-BR', { minimumFractionDigits: 2 });

/**
 * Converte valores digitados no formato brasileiro ou internacional para número.
 * Exemplos: "12,50", "12.50" e "1.234,56".
 */
export const parseCurrencyInput = (value: string): number | null => {
  const raw = value.trim().replace(/\s/g, '').replace(/^R\$/i, '');
  if (!raw) return null;

  const normalized = raw.includes(',')
    ? raw.replace(/\./g, '').replace(',', '.')
    : raw;
  const amount = Number(normalized);

  return Number.isFinite(amount) ? amount : null;
};

export const getInstallmentBaseDescription = (description: string): string =>
  description.replace(/\s*\(\d+\/\d+\)\s*$/, '').trim();

/** Retorna a chave de um parcelamento, inclusive para registros antigos. */
export const getInstallmentGroupKey = (transaction: Transaction): string | undefined => {
  if (transaction.installmentGroupId) return `id:${transaction.installmentGroupId}`;

  const isLegacyInstallment =
    transaction.installmentType === 'INSTALLMENT' &&
    (transaction.installmentsCount || 0) > 1 &&
    /\(\d+\/\d+\)\s*$/.test(transaction.description);

  if (!isLegacyInstallment) return undefined;

  return [
    'legacy',
    getInstallmentBaseDescription(transaction.description).toLowerCase(),
    transaction.amount,
    transaction.category,
    transaction.type,
    transaction.installmentsCount,
  ].join(':');
};

/**
 * Formata um objeto Date para a string "YYYY-MM-DD" no fuso horário local.
 */
export const formatDateToYYYYMMDD = (date: Date): string => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

/** Avança um número de meses sem deixar o Date transbordar para o mês seguinte. */
export const addMonthsClamped = (dateString: string, monthsToAdd: number): string => {
  const [year, month, day] = dateString.split('-').map(Number);
  const targetMonth = new Date(year, month - 1 + monthsToAdd, 1);
  const lastDayOfTargetMonth = new Date(
    targetMonth.getFullYear(),
    targetMonth.getMonth() + 1,
    0
  ).getDate();

  targetMonth.setDate(Math.min(day, lastDayOfTargetMonth));
  return formatDateToYYYYMMDD(targetMonth);
};

const CUSTOM_CATEGORIES_KEY = 'custom_categories';
const CUSTOM_CATEGORY_EMOJIS_KEY = 'custom_category_emojis';

/**
 * Obtém a lista de categorias personalizadas do localStorage.
 */
export const getCustomCategories = (): string[] => {
  try {
    const saved = localStorage.getItem(CUSTOM_CATEGORIES_KEY);
    return saved ? JSON.parse(saved) : ['Gasolina', 'Farmácia'];
  } catch (e) {
    return ['Gasolina', 'Farmácia'];
  }
};

/** Obtém o emoji associado a uma categoria personalizada. */
export const getCustomCategoryEmoji = (category: string): string | undefined => {
  try {
    const saved = localStorage.getItem(CUSTOM_CATEGORY_EMOJIS_KEY);
    const emojis: Record<string, string> = saved ? JSON.parse(saved) : {};
    return emojis[category];
  } catch (e) {
    return undefined;
  }
};

/**
 * Adiciona uma nova categoria personalizada ao localStorage se ainda não existir.
 */
export const addCustomCategory = (newCategory: string, emoji = '🏷️'): string[] => {
  const trimmed = newCategory.trim();
  if (!trimmed) return getCustomCategories();
  
  const current = getCustomCategories();
  // Verificar sem diferenciar maiúsculas/minúsculas
  const exists = current.some(c => c.toLowerCase() === trimmed.toLowerCase());
  
  if (!exists) {
    const updated = [...current, trimmed];
    localStorage.setItem(CUSTOM_CATEGORIES_KEY, JSON.stringify(updated));
    try {
      const savedEmojis = localStorage.getItem(CUSTOM_CATEGORY_EMOJIS_KEY);
      const emojis: Record<string, string> = savedEmojis ? JSON.parse(savedEmojis) : {};
      emojis[trimmed] = emoji;
      localStorage.setItem(CUSTOM_CATEGORY_EMOJIS_KEY, JSON.stringify(emojis));
    } catch (e) {
      // A categoria continua disponível mesmo se o emoji não puder ser salvo.
    }
    return updated;
  }
  
  return current;
};

/** Remove uma categoria personalizada, sem alterar lançamentos já registrados. */
export const removeCustomCategory = (category: string): string[] => {
  const updated = getCustomCategories().filter(item => item !== category);
  localStorage.setItem(CUSTOM_CATEGORIES_KEY, JSON.stringify(updated));

  try {
    const savedEmojis = localStorage.getItem(CUSTOM_CATEGORY_EMOJIS_KEY);
    const emojis: Record<string, string> = savedEmojis ? JSON.parse(savedEmojis) : {};
    delete emojis[category];
    localStorage.setItem(CUSTOM_CATEGORY_EMOJIS_KEY, JSON.stringify(emojis));
  } catch (e) {
    // A remoção da lista continua válida mesmo se o mapa de emojis estiver inválido.
  }

  return updated;
};
