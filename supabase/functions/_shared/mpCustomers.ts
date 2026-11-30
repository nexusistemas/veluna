import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

export interface SavedCardRow {
  id: string;
  user_id: string;
  mp_customer_id: string;
  mp_card_id: string;
  brand: string;
  brand_name: string;
  payment_type: string;
  first_six_digits: string;
  last_four_digits: string;
  expiration_month: number;
  expiration_year: number;
  cardholder_name: string;
  created_at: string;
}

export async function getAuthenticatedUserId(
  req: Request,
  serviceClient: SupabaseClient,
): Promise<string | null> {
  const authHeader = req.headers.get('Authorization') || req.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) return null;
  const jwt = authHeader.slice(7).trim();
  if (!jwt) return null;
  const { data, error } = await serviceClient.auth.getUser(jwt);
  if (error || !data?.user?.id) return null;
  return data.user.id;
}

export async function ensureMpCustomerId(params: {
  serviceClient: SupabaseClient;
  mpAccessToken: string;
  userId: string;
  email: string;
  firstName: string;
  lastName?: string;
  cpfDigits?: string;
}): Promise<string | null> {
  const { serviceClient, mpAccessToken, userId, email, firstName, lastName, cpfDigits } = params;

  const { data: profile } = await serviceClient
    .from('customer_profiles')
    .select('mp_customer_id')
    .eq('user_id', userId)
    .maybeSingle();

  const existingId = (profile as { mp_customer_id?: string | null } | null)?.mp_customer_id?.trim();
  if (existingId) return existingId;

  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) return null;

  let mpCustomerId: string | null = null;

  const searchRes = await fetch(
    `https://api.mercadopago.com/v1/customers/search?email=${encodeURIComponent(cleanEmail)}`,
    { headers: { Authorization: `Bearer ${mpAccessToken}` } },
  );
  if (searchRes.ok) {
    const searchData = (await searchRes.json()) as { results?: Array<{ id?: string }> };
    const foundId = searchData.results?.[0]?.id;
    if (foundId) mpCustomerId = String(foundId);
  }

  if (!mpCustomerId) {
    const cleanCpf = (cpfDigits || '').replace(/\D/g, '');
    const createRes = await fetch('https://api.mercadopago.com/v1/customers', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${mpAccessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        email: cleanEmail,
        first_name: firstName,
        ...(lastName ? { last_name: lastName } : {}),
        ...(cleanCpf.length === 11 ? { identification: { type: 'CPF', number: cleanCpf } } : {}),
      }),
    });
    if (createRes.ok) {
      const created = (await createRes.json()) as { id?: string };
      if (created.id) mpCustomerId = String(created.id);
    }
  }

  if (mpCustomerId) {
    await serviceClient
      .from('customer_profiles')
      .update({ mp_customer_id: mpCustomerId, updated_at: new Date().toISOString() })
      .eq('user_id', userId);
  }

  return mpCustomerId;
}

export async function saveCardToMpAndDb(params: {
  serviceClient: SupabaseClient;
  mpAccessToken: string;
  userId: string;
  mpCustomerId: string;
  saveCardToken: string;
  fallbackBrand?: string;
  fallbackType?: string;
}): Promise<SavedCardRow | null> {
  const { serviceClient, mpAccessToken, userId, mpCustomerId, saveCardToken, fallbackBrand, fallbackType } = params;
  if (!saveCardToken) return null;

  const res = await fetch(`https://api.mercadopago.com/v1/customers/${encodeURIComponent(mpCustomerId)}/cards`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${mpAccessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ token: saveCardToken }),
  });

  if (!res.ok) return null;
  const card = (await res.json()) as {
    id?: string | number;
    first_six_digits?: string;
    last_four_digits?: string;
    expiration_month?: number;
    expiration_year?: number;
    cardholder?: { name?: string };
    payment_method?: { id?: string; name?: string; payment_type_id?: string };
  };

  if (!card.id || !card.last_four_digits) return null;

  const record = {
    user_id: userId,
    mp_customer_id: mpCustomerId,
    mp_card_id: String(card.id),
    brand: String(card.payment_method?.id || fallbackBrand || 'card'),
    brand_name: String(card.payment_method?.name || card.payment_method?.id || fallbackBrand || 'Cartão'),
    payment_type: String(card.payment_method?.payment_type_id || fallbackType || 'credit_card'),
    first_six_digits: String(card.first_six_digits || ''),
    last_four_digits: String(card.last_four_digits),
    expiration_month: Number(card.expiration_month) || 1,
    expiration_year: Number(card.expiration_year) || new Date().getFullYear(),
    cardholder_name: String(card.cardholder?.name || ''),
    updated_at: new Date().toISOString(),
  };

  const { data } = await serviceClient
    .from('customer_saved_cards')
    .upsert(record, { onConflict: 'mp_card_id' })
    .select('*')
    .maybeSingle();

  return (data as SavedCardRow | null) ?? null;
}

export async function listSavedCardsForUser(
  serviceClient: SupabaseClient,
  userId: string,
): Promise<SavedCardRow[]> {
  const { data, error } = await serviceClient
    .from('customer_saved_cards')
    .select('id, user_id, mp_customer_id, mp_card_id, brand, brand_name, payment_type, first_six_digits, last_four_digits, expiration_month, expiration_year, cardholder_name, created_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });

  if (error || !data) return [];
  return data as SavedCardRow[];
}

export async function deleteSavedCardForUser(params: {
  serviceClient: SupabaseClient;
  mpAccessToken: string | null;
  userId: string;
  cardRowId: string;
}): Promise<boolean> {
  const { serviceClient, mpAccessToken, userId, cardRowId } = params;
  const { data: row } = await serviceClient
    .from('customer_saved_cards')
    .select('id, mp_customer_id, mp_card_id')
    .eq('id', cardRowId)
    .eq('user_id', userId)
    .maybeSingle();

  if (!row) return false;
  const card = row as { id: string; mp_customer_id: string; mp_card_id: string };

  if (mpAccessToken && card.mp_customer_id && card.mp_card_id) {
    await fetch(
      `https://api.mercadopago.com/v1/customers/${encodeURIComponent(card.mp_customer_id)}/cards/${encodeURIComponent(card.mp_card_id)}`,
      { method: 'DELETE', headers: { Authorization: `Bearer ${mpAccessToken}` } },
    ).catch(() => {});
  }

  const { error } = await serviceClient
    .from('customer_saved_cards')
    .delete()
    .eq('id', card.id)
    .eq('user_id', userId);

  return !error;
}
