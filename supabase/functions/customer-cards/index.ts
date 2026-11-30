import { corsHeaders, jsonResponse } from '../_shared/cors.ts';
import {
  deleteSavedCardForUser,
  getAuthenticatedUserId,
  listSavedCardsForUser,
} from '../_shared/mpCustomers.ts';
import { createServiceClient } from '../_shared/mpHelpers.ts';

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const serviceClient = createServiceClient();
    const userId = await getAuthenticatedUserId(req, serviceClient);
    if (!userId) {
      return jsonResponse({ error: 'Faça login para gerenciar seus cartões salvos.' }, 401);
    }

    const body = (await req.json().catch(() => ({}))) as {
      action?: 'list' | 'delete';
      card_id?: string;
    };

    if (body.action === 'delete') {
      const cardRowId = String(body.card_id || '').trim();
      if (!cardRowId) return jsonResponse({ error: 'ID do cartão é obrigatório.' }, 400);

      const { data: secrets } = await serviceClient
        .from('private_secrets')
        .select('mp_access_token')
        .eq('id', 1)
        .maybeSingle();

      const mpAccessToken =
        (secrets as { mp_access_token?: string | null } | null)?.mp_access_token?.trim() || null;

      const deleted = await deleteSavedCardForUser({
        serviceClient,
        mpAccessToken,
        userId,
        cardRowId,
      });

      if (!deleted) return jsonResponse({ error: 'Cartão não encontrado ou já excluído.' }, 404);
      const cards = await listSavedCardsForUser(serviceClient, userId);
      return jsonResponse({ ok: true, cards });
    }

    const cards = await listSavedCardsForUser(serviceClient, userId);
    return jsonResponse({ ok: true, cards });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Erro interno ao gerenciar cartões.';
    return jsonResponse({ error: message }, 500);
  }
});
