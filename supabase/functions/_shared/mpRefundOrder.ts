import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { dispatchOrderEmails } from './emailNotifier.ts';
import { extractMpErrorMessage, isMpOrderId } from './mpHelpers.ts';

export async function refundOrderPayment(params: {
  serviceClient: SupabaseClient;
  order: Record<string, unknown>;
  mpAccessToken: string;
}): Promise<{ ok: boolean; status?: number; body: Record<string, unknown> }> {
  const { serviceClient, order, mpAccessToken } = params;
  const orderId = String(order.id);
  const mpPaymentId = String(order.mp_payment_id ?? '').trim();

  if (!mpPaymentId) {
    return {
      ok: false,
      status: 400,
      body: { error: 'Este pedido não possui ID de pagamento online no Mercado Pago para estorno.' },
    };
  }

  if (order.payment_status === 'refunded') {
    return {
      ok: true,
      body: { ok: true, payment_status: 'refunded', order_status: String(order.status) },
    };
  }

  if (order.payment_status !== 'approved') {
    return {
      ok: false,
      status: 400,
      body: { error: 'Somente pagamentos já aprovados podem ser estornados no Mercado Pago.' },
    };
  }

  const useOrdersApi = isMpOrderId(mpPaymentId);
  const endpoint = useOrdersApi
    ? `https://api.mercadopago.com/v1/orders/${encodeURIComponent(mpPaymentId)}/refund`
    : `https://api.mercadopago.com/v1/payments/${encodeURIComponent(mpPaymentId)}/refunds`;

  const mpRes = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${mpAccessToken}`,
      'Content-Type': 'application/json',
      'X-Idempotency-Key': `refund-${orderId}-${Date.now()}`,
    },
    ...(useOrdersApi ? {} : { body: '{}' }),
  });

  const mpData = (await mpRes.json().catch(() => ({}))) as Record<string, unknown>;
  if (!mpRes.ok) {
    return {
      ok: false,
      status: 400,
      body: { error: extractMpErrorMessage(mpData, 'O Mercado Pago não permitiu estornar este pagamento.') },
    };
  }

  await serviceClient
    .from('orders')
    .update({
      payment_status: 'refunded',
      status: 'cancelled',
      updated_at: new Date().toISOString(),
    })
    .eq('id', orderId);

  await dispatchOrderEmails(serviceClient, { orderId, event: 'status_updated' }).catch(() => {});

  return {
    ok: true,
    body: {
      ok: true,
      payment_status: 'refunded',
      order_status: 'cancelled',
      mp_refund_status: String(mpData.status ?? 'refunded'),
    },
  };
}
