import { corsHeaders, jsonResponse } from '../_shared/cors.ts';
import { dispatchOrderEmails } from '../_shared/emailNotifier.ts';
import {
  createServiceClient,
  extractFirstMpPayment,
  extractMpErrorMessage,
  getEnv,
  isMpOrderId,
  isRequestAdmin,
  mapMpStatusToPaymentStatus,
  resolveMpOrderPaymentStatus,
  updateOrderPaymentSafe,
} from '../_shared/mpHelpers.ts';
import { notifyOrderWhatsapp } from '../_shared/whatsappNotifier.ts';

function splitCustomerName(fullName: string): { firstName: string; lastName?: string } {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  const firstName = (parts[0] || 'Cliente').slice(0, 60);
  const lastName = parts.length > 1 ? parts.slice(1).join(' ').slice(0, 60) : undefined;
  return { firstName, lastName };
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const body = (await req.json()) as {
      action?: 'pix' | 'card' | 'preference' | 'sync_status';
      order_id?: string;
      public_access_token?: string;
      card_form_data?: Record<string, unknown>;
    };

    const { action, order_id: orderId, public_access_token: publicToken, card_form_data: cardData } = body;
    if (!action || !orderId) {
      return jsonResponse({ error: 'Parâmetros action e order_id são obrigatórios.' }, 400);
    }

    const serviceClient = createServiceClient();
    const { data: order, error: orderErr } = await serviceClient.from('orders').select('*').eq('id', orderId).maybeSingle();
    if (orderErr || !order) return jsonResponse({ error: 'Pedido não encontrado.' }, 404);

    const authorized = Boolean(publicToken && order.public_access_token === publicToken) || (await isRequestAdmin(req, serviceClient));
    if (!authorized) return jsonResponse({ error: 'Não autorizado para acessar este pedido.' }, 401);

    const [secretsRes, settingsRes] = await Promise.all([
      serviceClient.from('private_secrets').select('mp_access_token').eq('id', 1).maybeSingle(),
      serviceClient.from('store_settings').select('store_name').eq('id', 1).maybeSingle(),
    ]);

    const mpAccessToken = (secretsRes.data as { mp_access_token?: string | null } | null)?.mp_access_token?.trim();
    if (!mpAccessToken) return jsonResponse({ error: 'Token do Mercado Pago ainda não configurado no painel.' }, 400);

    const storeName = (settingsRes.data as { store_name?: string } | null)?.store_name || 'Veluna Cosméticos';
    const orderTotalStr = Number(order.total).toFixed(2);
    const defaultEmail = `pedido.${String(order.order_number).replace(/\W/g, '')}@veluna.nexusistemas.app.br`;
    const { firstName, lastName } = splitCustomerName(String(order.customer_name || 'Cliente'));

    if (action === 'pix') {
      if (order.mp_pix_qr_code && order.payment_status === 'pending') {
        return jsonResponse({
          ok: true, mp_payment_id: order.mp_payment_id,
          qr_code: order.mp_pix_qr_code, qr_code_base64: order.mp_pix_qr_base64,
          status: 'pending', payment_status: order.payment_status,
        });
      }

      const payerEmail = (order.customer_email as string | null)?.trim() || defaultEmail;
      const fallbackExpiresIso = new Date(Date.now() + 30 * 60 * 1000).toISOString();

      const mpRes = await fetch('https://api.mercadopago.com/v1/orders', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${mpAccessToken}`,
          'Content-Type': 'application/json',
          'X-Idempotency-Key': `pix-ord-${order.id}-${Date.now()}`,
        },
        body: JSON.stringify({
          type: 'online',
          processing_mode: 'automatic',
          total_amount: orderTotalStr,
          external_reference: order.id,
          description: `Pedido #${order.order_number} - ${storeName}`.slice(0, 150),
          payer: { email: payerEmail, first_name: firstName, ...(lastName ? { last_name: lastName } : {}) },
          transactions: {
            payments: [{
              amount: orderTotalStr,
              payment_method: { id: 'pix', type: 'bank_transfer' },
              expiration_time: 'PT30M',
            }],
          },
        }),
      });

      const mpData = (await mpRes.json()) as Record<string, unknown>;
      if (!mpRes.ok) {
        return jsonResponse({ error: extractMpErrorMessage(mpData, 'Erro ao gerar Pix na API Orders do Mercado Pago.') }, 400);
      }

      const paymentObj = extractFirstMpPayment(mpData);
      const pmObj = (paymentObj?.payment_method as Record<string, unknown> | undefined) ?? {};
      const qrCode = (pmObj.qr_code as string | undefined) ?? null;
      const qrBase64 = (pmObj.qr_code_base64 as string | undefined) ?? null;
      const mpOrderId = mpData.id ? String(mpData.id) : null;
      const expiresAt = (paymentObj?.date_of_expiration as string | undefined) || fallbackExpiresIso;
      const { paymentStatus, rawStatus } = resolveMpOrderPaymentStatus(mpData);

      await serviceClient.from('orders').update({
        mp_payment_id: mpOrderId,
        mp_pix_qr_code: qrCode,
        mp_pix_qr_base64: qrBase64,
        pix_expires_at: expiresAt,
        updated_at: new Date().toISOString(),
      }).eq('id', order.id);

      return jsonResponse({ ok: true, mp_payment_id: mpOrderId, qr_code: qrCode, qr_code_base64: qrBase64, status: rawStatus, payment_status: paymentStatus });
    }

    if (action === 'card') {
      if (!cardData || typeof cardData !== 'object') {
        return jsonResponse({ error: 'Dados do cartão não enviados.' }, 400);
      }

      const rawPayer = (cardData.payer as Record<string, unknown> | undefined) ?? {};
      const rawId = rawPayer.identification as { type?: string; number?: string } | undefined;
      const payerEmail = String(rawPayer.email || order.customer_email || defaultEmail).trim();
      const paymentMethodId = String(cardData.payment_method_id ?? '').trim();
      const paymentTypeId = String(cardData.payment_type_id ?? 'credit_card').trim() || 'credit_card';
      const descriptor = storeName.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9 ]/g, '').trim().slice(0, 13);

      const mpRes = await fetch('https://api.mercadopago.com/v1/orders', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${mpAccessToken}`,
          'Content-Type': 'application/json',
          'X-Idempotency-Key': `card-ord-${order.id}-${Date.now()}`,
        },
        body: JSON.stringify({
          type: 'online',
          processing_mode: 'automatic',
          total_amount: orderTotalStr,
          external_reference: order.id,
          description: `Pedido #${order.order_number} - ${storeName}`.slice(0, 150),
          payer: {
            email: payerEmail,
            first_name: firstName,
            ...(lastName ? { last_name: lastName } : {}),
            ...(rawId?.number ? { identification: { type: rawId.type || 'CPF', number: String(rawId.number).replace(/\D/g, '') } } : {}),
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
        return jsonResponse({ error: extractMpErrorMessage(mpData, 'Erro ao processar cartão na API Orders do Mercado Pago.') }, 400);
      }

      const mpOrderId = mpData.id ? String(mpData.id) : null;
      const { paymentStatus, rawStatus, statusDetail } = resolveMpOrderPaymentStatus(mpData);
      await updateOrderPaymentSafe(serviceClient, order, paymentStatus, { mp_payment_id: mpOrderId });

      if (paymentStatus === 'approved' && order.payment_status !== 'approved') {
        await Promise.all([
          notifyOrderWhatsapp({ serviceClient, orderId: order.id, event: 'payment_approved' }).catch(() => {}),
          dispatchOrderEmails(serviceClient, { orderId: order.id, event: 'payment_approved' }).catch(() => {}),
        ]);
      }

      return jsonResponse({ ok: true, mp_payment_id: mpOrderId, status: rawStatus, status_detail: statusDetail, payment_status: paymentStatus });
    }

    if (action === 'preference') {
      const supabaseUrl = getEnv('SUPABASE_URL').replace(/\/+$/, '');
      const returnUrl = `https://veluna.nexusistemas.app.br/#/pedido/${order.id}?token=${encodeURIComponent(order.public_access_token)}`;
      const prefRes = await fetch('https://api.mercadopago.com/checkout/preferences', {
        method: 'POST',
        headers: { Authorization: `Bearer ${mpAccessToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: [{ title: `Pedido #${order.order_number} - ${storeName}`, quantity: 1, currency_id: 'BRL', unit_price: Number(orderTotalStr) }],
          external_reference: order.id,
          notification_url: `${supabaseUrl}/functions/v1/mp-webhook`,
          back_urls: { success: returnUrl, pending: returnUrl, failure: returnUrl },
          auto_return: 'approved',
        }),
      });
      const prefData = (await prefRes.json()) as Record<string, unknown>;
      if (!prefRes.ok || !prefData.init_point) {
        return jsonResponse({ error: String(prefData.message || 'Erro ao criar link de pagamento.') }, 400);
      }
      return jsonResponse({ ok: true, init_point: String(prefData.init_point), preference_id: String(prefData.id ?? '') });
    }

    if (action === 'sync_status') {
      if (order.payment_status === 'approved' || !order.mp_payment_id) {
        return jsonResponse({ ok: true, payment_status: order.payment_status, order_status: order.status });
      }

      const useOrdersApi = isMpOrderId(order.mp_payment_id);
      const endpoint = useOrdersApi
        ? `https://api.mercadopago.com/v1/orders/${encodeURIComponent(order.mp_payment_id)}`
        : `https://api.mercadopago.com/v1/payments/${encodeURIComponent(order.mp_payment_id)}`;

      const mpRes = await fetch(endpoint, { headers: { Authorization: `Bearer ${mpAccessToken}` } });
      if (!mpRes.ok) return jsonResponse({ ok: true, payment_status: order.payment_status, order_status: order.status });

      const mpData = (await mpRes.json()) as Record<string, unknown>;
      const resolved = useOrdersApi
        ? resolveMpOrderPaymentStatus(mpData)
        : { paymentStatus: mapMpStatusToPaymentStatus(String(mpData.status || 'pending'), mpData.status_detail as string | null), rawStatus: String(mpData.status || 'pending') };

      let orderStatus = String(order.status);
      if (resolved.paymentStatus !== order.payment_status) {
        orderStatus = await updateOrderPaymentSafe(serviceClient, order, resolved.paymentStatus);
        if (resolved.paymentStatus === 'approved') {
          await Promise.all([
            notifyOrderWhatsapp({ serviceClient, orderId: order.id, event: 'payment_approved' }).catch(() => {}),
            dispatchOrderEmails(serviceClient, { orderId: order.id, event: 'payment_approved' }).catch(() => {}),
          ]);
        } else if (resolved.paymentStatus === 'cancelled' && orderStatus === 'cancelled') {
          await dispatchOrderEmails(serviceClient, { orderId: order.id, event: 'pix_expired' }).catch(() => {});
        }
      }

      return jsonResponse({ ok: true, payment_status: resolved.paymentStatus, order_status: orderStatus, mp_status: resolved.rawStatus });
    }

    return jsonResponse({ error: 'Ação inválida.' }, 400);
  } catch (err) {
    return jsonResponse({ error: err instanceof Error ? err.message : 'Erro interno ao processar pagamento.' }, 500);
  }
});
