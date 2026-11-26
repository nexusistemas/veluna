import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.47.10';

export type LocalPaymentStatus = 'pending' | 'approved' | 'rejected' | 'refunded' | 'cancelled';

export function getEnv(name: string): string {
  return Deno.env.get(name)?.trim() ?? '';
}

export function createServiceClient(): SupabaseClient {
  const supabaseUrl = getEnv('SUPABASE_URL');
  const serviceRoleKey = getEnv('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error('Variáveis SUPABASE_URL ou SUPABASE_SERVICE_ROLE_KEY ausentes.');
  }
  return createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function isRequestAdmin(req: Request, serviceClient: SupabaseClient): Promise<boolean> {
  const authHeader = req.headers.get('Authorization') ?? '';
  if (!authHeader.toLowerCase().startsWith('bearer ')) return false;

  const supabaseUrl = getEnv('SUPABASE_URL');
  const anonKey = getEnv('SUPABASE_ANON_KEY');
  if (supabaseUrl && anonKey) {
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data, error } = await userClient.rpc('is_admin');
    if (!error && data === true) return true;
  }

  const jwt = authHeader.slice(7).trim();
  if (!jwt) return false;
  const { data: userData, error: userErr } = await serviceClient.auth.getUser(jwt);
  if (userErr || !userData?.user?.id) return false;

  const { data: adminRow } = await serviceClient
    .from('admin_users')
    .select('id')
    .eq('user_id', userData.user.id)
    .eq('is_active', true)
    .maybeSingle();

  return Boolean(adminRow?.id);
}

export function isMpOrderId(mpId: string | null | undefined): boolean {
  const clean = (mpId ?? '').trim();
  return Boolean(clean && !/^\d+$/.test(clean));
}

export function mapMpStatusToPaymentStatus(
  mpStatus: string | undefined | null,
  statusDetail?: string | null,
): LocalPaymentStatus {
  const status = (mpStatus ?? '').toLowerCase();
  const detail = (statusDetail ?? '').toLowerCase();

  if (status === 'approved' || status === 'processed') return 'approved';
  if (status === 'refunded' || status === 'charged_back') return 'refunded';
  if (status === 'cancelled' || status === 'canceled' || status === 'expired') return 'cancelled';
  if (status === 'failed' && detail === 'expired') return 'cancelled';
  if (status === 'rejected' || status === 'failed') return 'rejected';
  return 'pending';
}

export function extractFirstMpPayment(mpOrder: Record<string, unknown>): Record<string, unknown> | null {
  const txs = mpOrder.transactions as { payments?: unknown[] } | undefined;
  const first = Array.isArray(txs?.payments) ? txs.payments[0] : null;
  return first && typeof first === 'object' ? (first as Record<string, unknown>) : null;
}

export function resolveMpOrderPaymentStatus(mpOrder: Record<string, unknown>): {
  paymentStatus: LocalPaymentStatus;
  rawStatus: string;
  statusDetail: string | null;
} {
  const payment = extractFirstMpPayment(mpOrder);
  const rawStatus = String(payment?.status ?? mpOrder.status ?? 'pending');
  const statusDetail = (payment?.status_detail ?? mpOrder.status_detail ?? null) as string | null;
  return {
    paymentStatus: mapMpStatusToPaymentStatus(rawStatus, statusDetail),
    rawStatus,
    statusDetail,
  };
}

export function extractMpErrorMessage(mpData: Record<string, unknown>, fallback: string): string {
  const errors = mpData.errors as Array<{ message?: string; details?: string[] }> | undefined;
  if (Array.isArray(errors) && errors.length > 0) {
    const first = errors[0];
    if (first?.message) return String(first.message);
  }
  return String(mpData.message || fallback);
}

export async function updateOrderPaymentSafe(
  serviceClient: SupabaseClient,
  order: { id: string; status: string },
  paymentStatus: LocalPaymentStatus,
  extraFields: Record<string, unknown> = {},
): Promise<string> {
  const now = new Date().toISOString();
  const baseUpdate: Record<string, unknown> = { ...extraFields, payment_status: paymentStatus, updated_at: now };

  const isPendingOrder = order.status === 'pending_payment' || order.status === 'pending';
  if (paymentStatus === 'cancelled' && isPendingOrder) {
    await serviceClient.from('orders').update({ ...baseUpdate, status: 'cancelled' }).eq('id', order.id);
    return 'cancelled';
  }
  if (paymentStatus !== 'approved' || !isPendingOrder) {
    await serviceClient.from('orders').update(baseUpdate).eq('id', order.id);
    return order.status;
  }

  const { error: paidErr } = await serviceClient.from('orders').update({ ...baseUpdate, status: 'paid' }).eq('id', order.id);
  if (!paidErr) return 'paid';

  const { error: confirmedErr } = await serviceClient.from('orders').update({ ...baseUpdate, status: 'confirmed' }).eq('id', order.id);
  if (!confirmedErr) return 'confirmed';

  await serviceClient.from('orders').update(baseUpdate).eq('id', order.id);
  return order.status;
}
