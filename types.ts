
export enum TransactionType {
  ENTRY = 'ENTRADA',
  EXIT = 'SAÍDA'
}

export enum TransactionCategory {
  FOOD = 'Alimentação',
  TRANSPORT = 'Transporte',
  RENT = 'Aluguel',
  BILLS = 'Contas',
  SHOPPING = 'Compras',
  HEALTH = 'Saúde',
  ENTERTAINMENT = 'Lazer',
  FUN_ENTERTAINMENT = 'Entretenimento',
  TRAVEL = 'Viagem',
  PETS = 'Pets',
  BEAUTY = 'Beleza',
  SPORTS = 'Esportes',
  MAINTENANCE = 'Manutenção',
  EDUCATION = 'Educação',
  INVESTMENTS = 'Investimentos',
  SALARY = 'Salário',
  OTHERS = 'Outros'
}

export interface Transaction {
  id: string;
  description: string;
  amount: number;
  date: string;
  type: TransactionType;
  category: TransactionCategory | string;
  repetition?: 'NONE' | 'MONTHLY';
  installmentType?: 'FIXED' | 'INSTALLMENT';
  installmentsCount?: number;
  installmentGroupId?: string;
}

export interface User {
  name: string;
  email: string;
  isPremium: boolean;
  avatarUrl: string;
}
