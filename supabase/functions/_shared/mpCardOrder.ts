import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { dispatchOrderEmails } from './emailNotifier.ts';
import { ensureMpCustomerId, getAuthenticatedUserId, saveCardToMpAndDb } from './mpCustomers.ts';
import { extractMpErrorMessage, resolveMpOrderPaymentStatus, updateOrderPaymentSafe } from './mpHelpers.ts';
import { notifyOrderWhatsapp } from './whatsappNotifier.ts';

export async function processCardOrderPayment(params: {
  serviceClient: SupabaseClient;
  req: Request;
  order: Record<string, unknown>;
  mpAccessToken: string;
  storeName: string;
  orderTotalStr: string;
  defaultEmail: string;
  firstName: string;
  lastName?: string;
  cardData: Record<string, unknown>;
}): Promise<{ ok: boolean; status?: number; body: Record<string, unknown> }> {
  const {
    serviceClient, req, order, mpAccessToken, storeName,
    orderTotalStr, defaultEmail, firstName, lastName, cardData,
  } = params;

  const rawPayer = (cardData.payer as Record<string, unknown> | undefined) ?? {};
  const rawId = rawPayer.identification as { type?: string; number?: string } | undefined;
  const payerEmail = String(rawPayer.email || order.customer_email || defaultEmail).trim();
  const cpfDigits = String(rawId?.number || order.customer_cpf || '').replace(/\D/g, '');
  const paymentMethodId = String(cardData.payment_method_id ?? '').trim();
  const paymentTypeId = String(cardData.payment_type_id ?? 'credit_card').trim() || 'credit_card';
  const descriptor = storeName
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9 ]/g, '')
    .trim()
    .slice(0, 13);

  const authUserId =
    (order.customer_user_id as string | null) || (await getAuthenticatedUserId(req, serviceClient));
  const saveCard = Boolean(cardData.save_card);
  const saveCardToken = typeof cardData.save_card_token === 'string' ? cardData.save_card_token.trim() : '';
  const savedCardId = typeof cardData.saved_card_id === 'string' ? cardData.saved_card_id.trim() : '';

  let mpCustomerId: string | null = null;
  if (authUserId && (savedCardId || (saveCard && saveCardToken))) {
    mpCustomerId = await ensureMpCustomerId({
      serviceClient,
      mpAccessToken,
      userId: authUserId,
      email: payerEmail,
      firstName,
      lastName,
      cpfDigits,
    }).catch(() => null);
  }

  const mpRes = await fetch('https://api.mercadopago.com/v1/orders', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${mpAccessToken}`,
      'Content-Type': 'application/json',
      'X-Idempotency-Key': `card-ord-${String(order.id)}-${Date.now()}`,
    },
    body: JSON.stringify({
      type: 'online',
      processing_mode: 'automatic',
      total_amount: orderTotalStr,
      external_reference: String(order.id),
      description: `Pedido #${String(order.order_number)} - ${storeName}`.slice(0, 150),
      payer: {
        ...(mpCustomerId ? { customer_id: mpCustomerId } : {}),
        email: payerEmail,
        first_name: firstName,
        ...(lastName ? { last_name: lastName } : {}),
        ...(cpfDigits ? { identification: { type: rawId?.type || 'CPF', number: cpfDigits } } : {}),
      },
      transactions: {
        payments: [{
          amount: orderTotalStr,
          payment_method: {
            ...(paymentMethodId ? { id: paymentMethodId } : {}),
            type: paymentTypeId,
            token: String(cardData.token ?? ''),
            installments: Number(cardData.installments) || 1,
            ...(descriptor ? { statement_descriptor: descriptor } : {}),
          },
        }],
      },
    }),
  });

  const mpData = (await mpRes.json()) as Record<string, unknown>;
  if (!mpRes.ok) {
    return {
      ok: false,
      status: 400,
      body: { error: extractMpErrorMessage(mpData, 'Cartão não autorizado pelo Mercado Pago.') },
    };
  }

  const mpOrderId = mpData.id ? String(mpData.id) : null;
  const { paymentStatus, rawStatus, statusDetail } = resolveMpOrderPaymentStatus(mpData);
  await updateOrderPaymentSafe(serviceClient, order, paymentStatus, { mp_payment_id: mpOrderId });

  if (paymentStatus === 'approved' && order.payment_status !== 'approved') {
    await Promise.all([
      notifyOrderWhatsapp({ serviceClient, orderId: String(order.id), event: 'payment_approved' }).catch(() => {}),
      dispatchOrderEmails(serviceClient, { orderId: String(order.id), event: 'payment_approved' }).catch(() => {}),
    ]);
  }

  let cardSaved = false;
  if (authUserId && mpCustomerId && saveCard && saveCardToken && paymentStatus !== 'rejected' && paymentStatus !== 'cancelled') {
    const saved = await saveCardToMpAndDb({
      serviceClient,
      mpAccessToken,
      userId: authUserId,
      mpCustomerId,
      saveCardToken,
      fallbackBrand: paymentMethodId,
      fallbackType: paymentTypeId,
    }).catch(() => null);
    cardSaved = Boolean(saved);
  }

  return {
    ok: true,
    body: {
      ok: true,
      mp_payment_id: mpOrderId,
      status: rawStatus,
      status_detail: statusDetail,
      payment_status: paymentStatus,
      card_saved: cardSaved,
    },
  };
}
