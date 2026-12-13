import { Transaction } from '../types';
import { supabase } from './supabase';

const PAGE_SIZE = 500;
const BATCH_SIZE = 100;

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record).sort().map(key => `${JSON.stringify(key)}:${canonical(record[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

function parseLocalTransactions(): Transaction[] {
  const raw = localStorage.getItem('transactions');
  if (!raw) return [];
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed)) throw new Error('Os lançamentos salvos neste aparelho estão em formato inválido.');
  for (const item of parsed) {
    if (!item || typeof item.id !== 'string' || typeof item.description !== 'string' ||
        typeof item.amount !== 'number' || typeof item.date !== 'string' ||
        typeof item.type !== 'string' || typeof item.category !== 'string') {
      throw new Error('Há um lançamento local inválido. Os dados foram mantidos neste aparelho.');
    }
  }
  return parsed as Transaction[];
}

async function fetchTransactions(userId: string): Promise<Transaction[]> {
  const all: Transaction[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from('user_transactions')
      .select('id, transaction_data')
      .eq('user_id', userId)
      .order('id')
      .range(from, from + PAGE_SIZE - 1);
    if (error) throw error;
    const page = data ?? [];
    all.push(...page.map(row => row.transaction_data as Transaction));
    if (page.length < PAGE_SIZE) return all;
  }
}

export interface TransactionBootstrap {
  transactions: Transaction[];
  importedCount: number;
}

/** Importa o histórico local uma única vez por conteúdo e só conclui após releitura do banco. */
export async function bootstrapTransactions(userId: string): Promise<TransactionBootstrap> {
  const owner = localStorage.getItem('transactions_owner_uid');
  if (owner && owner !== userId) {
    throw new Error('Este aparelho contém um histórico local já associado a outra conta. Para proteger a privacidade, esse histórico não foi importado para esta conta.');
  }
  const local = parseLocalTransactions();
  const remote = await fetchTransactions(userId);
  const remoteById = new Map(remote.map(item => [item.id, item]));
  const imports: Transaction[] = [];
  const localVersionByOriginalId = new Map<string, Transaction>();
  for (const item of local) {
    const existing = remoteById.get(item.id);
    if (!existing) {
      imports.push(item);
      continue;
    }
    if (canonical(existing) !== canonical(item)) {
      // Preserva as duas versões em caso de edição divergente entre aparelhos.
      // O identificador determinístico torna as tentativas de importação repetíveis.
      const localCopy = { ...item, id: `legacy_${userId}_${item.id}` };
      const existingCopy = remoteById.get(localCopy.id);
      if (existingCopy && canonical(existingCopy) !== canonical(localCopy)) {
        throw new Error('Foi encontrada uma divergência de dados que precisa de análise antes de sincronizar. O histórico local foi preservado.');
      }
      if (!existingCopy) imports.push(localCopy);
      localVersionByOriginalId.set(item.id, localCopy);
    }
  }

  for (let offset = 0; offset < imports.length; offset += BATCH_SIZE) {
    const batch = imports.slice(offset, offset + BATCH_SIZE).map(item => ({
      user_id: userId,
      id: item.id,
      transaction_data: item,
    }));
    const { error } = await supabase.from('user_transactions').upsert(batch, {
      onConflict: 'user_id,id',
      ignoreDuplicates: true,
    });
    if (error) throw error;
  }

  const confirmed = await fetchTransactions(userId);
  const confirmedById = new Map(confirmed.map(item => [item.id, item]));
  for (const item of local) {
    const expected = localVersionByOriginalId.get(item.id) ?? item;
    const saved = confirmedById.get(expected.id);
    if (!saved || canonical(saved) !== canonical(expected)) {
      throw new Error('Não foi possível confirmar todos os lançamentos no Supabase. A cópia deste aparelho foi mantida; tente novamente com uma conexão estável.');
    }
  }
  localStorage.setItem('transactions_owner_uid', userId);
  return { transactions: confirmed, importedCount: imports.length };
}

export async function saveTransaction(userId: string, transaction: Transaction): Promise<void> {
  const { error } = await supabase.from('user_transactions').upsert({
    user_id: userId,
    id: transaction.id,
    transaction_data: transaction,
    updated_at: new Date().toISOString(),
  }, { onConflict: 'user_id,id' });
  if (error) throw error;
}

export async function saveTransactions(userId: string, transactions: Transaction[]): Promise<void> {
  for (let offset = 0; offset < transactions.length; offset += BATCH_SIZE) {
    const batch = transactions.slice(offset, offset + BATCH_SIZE).map(transaction => ({
      user_id: userId,
      id: transaction.id,
      transaction_data: transaction,
      updated_at: new Date().toISOString(),
    }));
    const { error } = await supabase.from('user_transactions').upsert(batch, { onConflict: 'user_id,id' });
    if (error) throw error;
  }
}

export async function removeTransactions(userId: string, ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const { error } = await supabase.from('user_transactions').delete().eq('user_id', userId).in('id', ids);
  if (error) throw error;
}
