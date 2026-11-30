import { formatBRL, onlyDigits } from './formatters';
import {
  loadMercadoPagoSdk,
  type MercadoPagoInstance,
  type MercadoPagoSecureField,
} from './mercadoPagoSdk';

export interface CardInstallmentOption {
  installments: number;
  label: string;
}

export function formatCpfInput(value: string): string {
  const d = onlyDigits(value).slice(0, 11);
  if (d.length <= 3) return d;
  if (d.length <= 6) return `${d.slice(0, 3)}.${d.slice(3)}`;
  if (d.length <= 9) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6)}`;
  return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
}

export async function mountNewCardSecureFields(params: {
  mpPublicKey: string;
  numberId: string;
  expId: string;
  cvvId: string;
  total: number;
  isActive: () => boolean;
  onMetaChange: (meta: {
    brandId?: string;
    paymentType: string;
    installmentOptions?: CardInstallmentOption[];
    defaultInstallments?: number;
  }) => void;
}): Promise<{ mp: MercadoPagoInstance; mounted: MercadoPagoSecureField[] }> {
  const { mpPublicKey, numberId, expId, cvvId, total, isActive, onMetaChange } = params;
  const mp = await loadMercadoPagoSdk(mpPublicKey);

  [numberId, expId, cvvId].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.innerHTML = '';
  });

  const style = { fontSize: '14px', color: '#1c1917' };
  const numField = mp.fields.create('cardNumber', { placeholder: 'Número do cartão', style }).mount(numberId);
  const expField = mp.fields.create('expirationDate', { placeholder: 'MM/AA', style }).mount(expId);
  const cvvField = mp.fields.create('securityCode', { placeholder: 'CVV', style }).mount(cvvId);

  numField.on('binChange', async (data) => {
    const bin = typeof data.bin === 'string' ? data.bin : '';
    if (bin.length < 6) return;
    try {
      const pm = await mp.getPaymentMethods({ bin });
      const method = pm?.results?.[0];
      if (!isActive()) return;
      const nextType = method?.payment_type_id || 'credit_card';
      if (nextType === 'debit_card') {
        onMetaChange({
          brandId: method?.id,
          paymentType: nextType,
          installmentOptions: [{ installments: 1, label: `1x de ${formatBRL(total)} (Débito)` }],
          defaultInstallments: 1,
        });
        return;
      }

      const instRes = await mp.getInstallments({
        amount: total.toFixed(2),
        bin,
        paymentTypeId: nextType,
      });
      const costs = instRes?.[0]?.payer_costs ?? [];
      if (!isActive()) return;
      onMetaChange({
        brandId: method?.id,
        paymentType: nextType,
        ...(costs.length > 0
          ? {
              installmentOptions: costs.map((c) => ({
                installments: c.installments,
                label: c.recommended_message || `${c.installments}x`,
              })),
              defaultInstallments: costs[0].installments,
            }
          : {}),
      });
    } catch {
      // Mantém opções padrão
    }
  });

  return { mp, mounted: [numField, expField, cvvField] };
}
