import { useEffect, useId, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { loadMercadoPagoSdk, type MercadoPagoBrickController } from '../../lib/mercadoPagoSdk';

interface GuestCardBrickProps {
  mpPublicKey: string;
  total: number;
  resolvedEmail: string | null;
  approved: boolean;
  onSubmitPayment: (formData: Record<string, unknown>) => Promise<void>;
  onBrickError: (message: string) => void;
}

export default function GuestCardBrick({
  mpPublicKey,
  total,
  resolvedEmail,
  approved,
  onSubmitPayment,
  onBrickError,
}: GuestCardBrickProps) {
  const rawId = useId();
  const containerId = `mp-card-brick-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const [brickLoading, setBrickLoading] = useState(true);

  useEffect(() => {
    const cleanKey = mpPublicKey.trim();
    if (!cleanKey || approved) {
      setBrickLoading(false);
      return;
    }

    let active = true;
    let controller: MercadoPagoBrickController | null = null;
    setBrickLoading(true);

    const mountBrick = async () => {
      try {
        const mp = await loadMercadoPagoSdk(cleanKey);
        if (!active) return;
        const containerEl = document.getElementById(containerId);
        if (containerEl) containerEl.innerHTML = '';

        const bricks = mp.bricks();
        controller = await bricks.create('cardPayment', containerId, {
          initialization: {
            amount: Number(total.toFixed(2)),
            payer: resolvedEmail ? { email: resolvedEmail } : undefined,
          },
          customization: {
            visual: {
              style: {
                theme: 'flat',
                customVariables: {
                  baseColor: '#db2777',
                  borderRadiusLarge: '14px',
                  borderRadiusMedium: '12px',
                },
              },
            },
            paymentMethods: { maxInstallments: 12 },
          },
          callbacks: {
            onReady: () => {
              if (active) setBrickLoading(false);
            },
            onSubmit: async (formData) => {
              await onSubmitPayment(formData);
            },
            onError: () => {
              if (active) {
                setBrickLoading(false);
                onBrickError('Não foi possível carregar o formulário de cartão. Use o link seguro abaixo.');
              }
            },
          },
        });
      } catch (err) {
        if (active) {
          setBrickLoading(false);
          onBrickError(err instanceof Error ? err.message : 'Erro ao inicializar pagamento no cartão.');
        }
      }
    };

    void mountBrick();
    return () => {
      active = false;
      if (controller) Promise.resolve(controller.unmount()).catch(() => {});
    };
  }, [mpPublicKey, total, resolvedEmail, containerId, approved, onSubmitPayment, onBrickError]);

  return (
    <div className="space-y-2">
      {brickLoading && (
        <div className="flex items-center justify-center gap-2 py-6 text-xs text-stone-500">
          <Loader2 className="h-4 w-4 animate-spin text-brand" />
          Carregando formulário seguro de cartão...
        </div>
      )}
      <div id={containerId} />
    </div>
  );
}
