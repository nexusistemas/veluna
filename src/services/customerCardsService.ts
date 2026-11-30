import { isSupabaseConfigured, supabase } from '../lib/supabase';
import type { CustomerSavedCard } from '../types/customer';

async function invokeCustomerCards(
  body: { action: 'list' } | { action: 'delete'; card_id: string },
): Promise<CustomerSavedCard[]> {
  if (!isSupabaseConfigured) return [];

  const { data: sessionData } = await supabase.auth.getSession();
  if (!sessionData.session) return [];

  const { data, error } = await supabase.functions.invoke('customer-cards', { body });
  if (error) {
    throw new Error(error.message || 'Erro ao acessar cartões salvos.');
  }

  const parsed = data as { ok?: boolean; cards?: CustomerSavedCard[]; error?: string } | null;
  if (parsed?.error) throw new Error(parsed.error);
  return parsed?.cards ?? [];
}

export function listMySavedCards(): Promise<CustomerSavedCard[]> {
  return invokeCustomerCards({ action: 'list' });
}

export function deleteMySavedCard(cardId: string): Promise<CustomerSavedCard[]> {
  return invokeCustomerCards({ action: 'delete', card_id: cardId });
}
