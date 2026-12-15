import { useState, useEffect, type FormEvent } from 'react';
import {
  X,
  Plus,
  Minus,
  Copy,
  Check,
  ExternalLink,
  AlertCircle,
  Landmark,
  Link2,
  CreditCard,
} from 'lucide-react';
import { doc, setDoc, serverTimestamp } from 'firebase/firestore';
import { auth, db, OperationType, handleFirestoreError } from '../lib/firebase';
import {
  formatCurrency,
  type CreatorProfile,
  type CurrencyCode,
  type MenuItem,
} from '../data/nomsoDefaults';

export interface BasketItem {
  item: MenuItem;
  quantity: number;
}

interface TreatCheckoutDrawerProps {
  open: boolean;
  onClose: () => void;
  basket: BasketItem[];
  customAmountNgn: number;
  currency: CurrencyCode;
  profile: CreatorProfile;
  hostedCheckoutAvailable: boolean;
  onUpdateQty: (itemId: string, delta: number) => void;
  onSetCustomAmount: (amountNgn: number) => void;
  onClearCustomAmount: () => void;
  onSuccessComplete: () => void;
}

type PaymentMethodTab = 'bachs_transfer' | 'bachs_link' | 'bachs_checkout';

function generateGiftId(): string {
  const randomPart = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `gift_${Date.now()}_${randomPart}`;
}

function generateReference(): string {
  return `NOMSO-${Math.floor(1000 + Math.random() * 9000)}`;
}

export function TreatCheckoutDrawer({
  open,
  onClose,
  basket,
  customAmountNgn,
  currency,
  profile,
  hostedCheckoutAvailable,
  onUpdateQty,
  onSetCustomAmount,
  onClearCustomAmount,
  onSuccessComplete,
}: TreatCheckoutDrawerProps) {
  const [supporterName, setSupporterName] = useState('');
  const [drawerCustomInput, setDrawerCustomInput] = useState('1000');
  const [note, setNote] = useState('');
  const [paymentMethod, setPaymentMethod] =
    useState<PaymentMethodTab>('bachs_transfer');
  const [paymentRef, setPaymentRef] = useState(() => generateReference());
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<{
    reference: string;
    supporterName: string;
    dishSummary: string;
    totalNgn: number;
    totalUsd: number;
    method: PaymentMethodTab;
  } | null>(null);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', handleKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  useEffect(() => {
    if (open) {
      setErrorMsg(null);
      if (profile.bachsAccountNumber) {
        setPaymentMethod('bachs_transfer');
      } else if (profile.bachsPaymentLink) {
        setPaymentMethod('bachs_link');
      } else if (hostedCheckoutAvailable) {
        setPaymentMethod('bachs_checkout');
      }
    }
  }, [open, profile.bachsAccountNumber, profile.bachsPaymentLink, hostedCheckoutAvailable]);

  if (!open) return null;

  const basketNgn = basket.reduce(
    (sum, entry) => sum + entry.item.priceNgn * entry.quantity,
    0
  );
  const basketUsd = basket.reduce(
    (sum, entry) => sum + entry.item.priceUsd * entry.quantity,
    0
  );

  const customUsd = Math.max(1, Math.round((customAmountNgn / 1500) * 100) / 100);
  const totalNgn = basketNgn + customAmountNgn;
  const totalUsd = Math.round((basketUsd + (customAmountNgn > 0 ? customUsd : 0)) * 100) / 100;

  const dishSummaryParts = basket.map(
    (entry) => `${entry.quantity}× ${entry.item.title}`
  );
  if (customAmountNgn > 0) {
    dishSummaryParts.push(
      `Custom Treat (${formatCurrency(customAmountNgn, customUsd, currency)})`
    );
  }
  const dishSummary = (dishSummaryParts.join(', ') || 'Meal Treat').slice(0, 160);
  const dishIds = [
    ...basket.map((entry) => entry.item.id).slice(0, 9),
    ...(customAmountNgn > 0 ? ['custom_treat'] : []),
  ].slice(0, 10);

  const handleCopy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      setErrorMsg('Copy failed — please highlight and copy manually.');
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const cleanName = supporterName.trim().slice(0, 60);
    if (!cleanName) {
      setErrorMsg('Please enter your name or nickname so Nomso knows who to thank.');
      return;
    }
    if (totalNgn < 1000 || dishIds.length === 0) {
      setErrorMsg('Minimum meal treat amount is ₦1,000 with no maximum limit.');
      return;
    }

    const cleanNote = note.trim().slice(0, 280);
    const giftId = generateGiftId();
    const safeRef = paymentRef.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || generateReference();

    setSubmitting(true);
    try {
      let checkoutRedirectUrl: string | null = null;

      if (paymentMethod === 'bachs_checkout') {
        const resp = await fetch('/api/bachs/checkout', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            amount: currency === 'USD' ? totalUsd : totalNgn,
            currency,
            reference: safeRef,
            supporterName: cleanName,
            dishSummary,
          }),
        });
        const data = (await resp.json()) as {
          configured?: boolean;
          checkoutUrl?: string;
          error?: string;
          message?: string;
        };
        if (!data.configured) {
          setErrorMsg(
            data.message ||
              'Hosted checkout key is not configured. Please switch to Bachs Bank Transfer or Payment Link.'
          );
          setSubmitting(false);
          return;
        }
        if (data.error || !data.checkoutUrl) {
          setErrorMsg(data.error || 'Could not start Bachs checkout session.');
          setSubmitting(false);
          return;
        }
        checkoutRedirectUrl = data.checkoutUrl;
      }

      const senderUid = auth.currentUser?.uid || 'guest';
      const payload = {
        supporterName: cleanName,
        dishSummary,
        dishIds,
        amountNgn: Math.round(totalNgn),
        amountUsd: Number(totalUsd.toFixed(2)),
        currency,
        paymentMethod,
        paymentReference: safeRef,
        note: cleanNote,
        status: 'pledged' as const,
        creatorReply: '',
        cheersCount: 0,
        senderUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      const path = `mealGifts/${giftId}`;
      try {
        await setDoc(doc(db, 'mealGifts', giftId), payload);
      } catch (fsErr) {
        handleFirestoreError(fsErr, OperationType.CREATE, path);
      }

      if (checkoutRedirectUrl) {
        window.location.assign(checkoutRedirectUrl);
        return;
      }

      setReceipt({
        reference: safeRef,
        supporterName: cleanName,
        dishSummary,
        totalNgn,
        totalUsd,
        method: paymentMethod,
      });
      setPaymentRef(generateReference());
      onSuccessComplete();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Unable to record your meal treat right now.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const resetAndClose = () => {
    setReceipt(null);
    setSupporterName('');
    setNote('');
    setErrorMsg(null);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#18181B]/60"
      role="dialog"
      aria-modal="true"
      aria-labelledby="treat-drawer-title"
      onClick={resetAndClose}
    >
      <div
        className="w-full max-w-lg bg-white h-full overflow-y-auto border-l border-[#E4E4E7] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 z-10 bg-white/95 backdrop-blur-sm px-6 py-4 border-b border-[#E4E4E7] flex items-center justify-between gap-4">
          <div>
            <h2
              id="treat-drawer-title"
              className="font-display text-xl font-semibold text-[#18181B]"
            >
              {receipt ? 'Meal Treat Sent' : 'Your Treat Basket'}
            </h2>
            <p className="text-xs text-[#71717A] mt-0.5">
              For @{profile.handle} · Direct via Bachs
            </p>
          </div>
          <button
            type="button"
            onClick={resetAndClose}
            aria-label="Close treat basket"
            className="inline-flex items-center justify-center w-10 h-10 rounded-lg border border-[#E4E4E7] text-[#18181B] hover:bg-[#F4F4F5] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 flex-1 space-y-6">
          {receipt ? (
            <div className="space-y-6">
              <div className="bg-[#FAFAFA] border border-[#E4E4E7] rounded-xl p-6 space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#15803D]">
                    <Check className="w-4 h-4" aria-hidden="true" />
                    Posted to Nomso’s Wall
                  </span>
                  <span className="font-mono text-xs text-[#52525B] tabular-nums">
                    {receipt.reference}
                  </span>
                </div>

                <div>
                  <p className="font-display text-2xl font-semibold text-[#18181B]">
                    Thank you, {receipt.supporterName}!
                  </p>
                  <p className="text-sm text-[#52525B] mt-1 leading-relaxed">
                    Your treat ({receipt.dishSummary}) totaling{' '}
                    <span className="font-mono font-medium text-[#18181B] tabular-nums">
                      {formatCurrency(receipt.totalNgn, receipt.totalUsd, currency)}
                    </span>{' '}
                    is now live on Nomso’s table.
                  </p>
                </div>

                {receipt.method === 'bachs_link' && profile.bachsPaymentLink && (
                  <a
                    href={profile.bachsPaymentLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 text-sm font-medium text-white bg-[#D97706] hover:bg-[#B45309] rounded-lg transition-colors min-h-[44px]"
                  >
                    <span>Complete Payment on Bachs</span>
                    <ExternalLink className="w-4 h-4" aria-hidden="true" />
                  </a>
                )}
              </div>

              <div className="flex flex-col sm:flex-row gap-3">
                <button
                  type="button"
                  onClick={() =>
                    handleCopy(
                      'share',
                      `I just bought Nomso ${receipt.dishSummary} on Food Table! ${window.location.href}`
                    )
                  }
                  className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-[#18181B] bg-[#F4F4F5] hover:bg-[#E4E4E7] rounded-lg transition-colors min-h-[44px]"
                >
                  {copiedKey === 'share' ? (
                    <>
                      <Check className="w-4 h-4 text-[#15803D]" />
                      <span>Copied Share Message</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4" />
                      <span>Copy Share Message</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={resetAndClose}
                  className="flex-1 px-4 py-2.5 text-sm font-medium text-white bg-[#18181B] hover:bg-[#27272A] rounded-lg transition-colors min-h-[44px]"
                >
                  Back to Table
                </button>
              </div>
            </div>
          ) : basket.length === 0 && customAmountNgn <= 0 ? (
            <div className="py-10 space-y-6">
              <div className="text-center space-y-2">
                <p className="font-display text-xl font-medium text-[#18181B]">
                  Your basket is empty
                </p>
                <p className="text-sm text-[#71717A] max-w-xs mx-auto">
                  Enter any meal amount from ₦1,000 (no maximum) or pick a
                  Nigerian dish from the menu.
                </p>
              </div>

              <div className="bg-[#FAFAFA] border border-[#E4E4E7] rounded-xl p-5 space-y-3">
                <label
                  htmlFor="drawer-custom-amount"
                  className="block text-sm font-medium text-[#18181B]"
                >
                  Send Custom Amount (NGN ₦, min 1,000)
                </label>
                <div className="flex gap-2">
                  <input
                    id="drawer-custom-amount"
                    type="number"
                    min={1000}
                    step={100}
                    value={drawerCustomInput}
                    onChange={(e) => setDrawerCustomInput(e.target.value)}
                    className="flex-1 min-h-[44px] px-3.5 font-mono text-sm bg-white border border-[#D4D4D8] rounded-lg focus:outline-none focus:border-[#D97706]"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const val = Number(drawerCustomInput);
                      if (!Number.isFinite(val) || val < 1000) {
                        setErrorMsg('Minimum meal amount is ₦1,000.');
                        return;
                      }
                      setErrorMsg(null);
                      onSetCustomAmount(Math.round(val));
                    }}
                    className="px-4 py-2.5 text-sm font-medium text-white bg-[#D97706] hover:bg-[#B45309] rounded-lg whitespace-nowrap shrink-0"
                  >
                    Continue
                  </button>
                </div>
                {errorMsg && (
                  <p className="text-xs text-[#B91C1C]">{errorMsg}</p>
                )}
              </div>

              <div className="text-center">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-5 py-2.5 text-sm font-medium text-[#18181B] bg-[#F4F4F5] hover:bg-[#E4E4E7] rounded-lg"
                >
                  Browse Menu
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-6">
              {/* Itemized List */}
              <div className="divide-y divide-[#E4E4E7] border-t border-b border-[#E4E4E7]">
                {basket.map(({ item, quantity }) => (
                  <div
                    key={item.id}
                    className="py-3.5 flex items-center justify-between gap-4"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#18181B] truncate">
                        {item.title}
                      </p>
                      <p className="font-mono text-xs text-[#71717A] tabular-nums mt-0.5">
                        {formatCurrency(item.priceNgn, item.priceUsd, currency)} each
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => onUpdateQty(item.id, -1)}
                        aria-label={`Remove one ${item.title}`}
                        className="w-8 h-8 rounded-md border border-[#E4E4E7] flex items-center justify-center hover:bg-[#F4F4F5]"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="font-mono text-sm w-5 text-center tabular-nums">
                        {quantity}
                      </span>
                      <button
                        type="button"
                        onClick={() => onUpdateQty(item.id, 1)}
                        aria-label={`Add one ${item.title}`}
                        className="w-8 h-8 rounded-md border border-[#E4E4E7] flex items-center justify-center hover:bg-[#F4F4F5]"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}

                {customAmountNgn > 0 && (
                  <div className="py-3.5 flex items-center justify-between gap-4">
                    <div>
                      <p className="text-sm font-medium text-[#18181B]">
                        Custom Food Treat
                      </p>
                      <p className="font-mono text-xs text-[#71717A] tabular-nums mt-0.5">
                        {formatCurrency(customAmountNgn, customUsd, currency)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={onClearCustomAmount}
                      className="text-xs text-[#71717A] hover:text-[#18181B] underline underline-offset-2"
                    >
                      Remove
                    </button>
                  </div>
                )}
              </div>

              {/* Subtotal */}
              <div className="flex items-baseline justify-between">
                <span className="text-sm font-medium text-[#52525B]">Total Treat</span>
                <div className="text-right">
                  <p className="font-display text-2xl font-semibold text-[#18181B] tabular-nums">
                    {formatCurrency(totalNgn, totalUsd, currency)}
                  </p>
                  <p className="font-mono text-xs text-[#71717A] tabular-nums">
                    {currency === 'NGN'
                      ? `≈ $${totalUsd.toFixed(2)} USD`
                      : `≈ ₦${Math.round(totalNgn).toLocaleString('en-NG')}`}
                  </p>
                </div>
              </div>

              {/* Supporter Name & Note */}
              <div className="space-y-4">
                <div>
                  <label
                    htmlFor="supporter-name"
                    className="block text-sm font-medium text-[#18181B] mb-1.5"
                  >
                    Your Name or Handle
                  </label>
                  <input
                    id="supporter-name"
                    type="text"
                    maxLength={60}
                    value={supporterName}
                    onChange={(e) => setSupporterName(e.target.value)}
                    placeholder="e.g. Chidi, Ada, or @devfriend"
                    className="w-full min-h-[44px] px-3.5 py-2.5 text-sm bg-[#FAFAFA] border border-[#D4D4D8] rounded-lg focus:outline-none focus:border-[#D97706] focus:bg-white"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label
                      htmlFor="supporter-note"
                      className="block text-sm font-medium text-[#18181B]"
                    >
                      Meal Note (Optional)
                    </label>
                    <span className="font-mono text-xs text-[#71717A] tabular-nums">
                      {note.length}/280
                    </span>
                  </div>
                  <textarea
                    id="supporter-note"
                    rows={3}
                    maxLength={280}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Enjoy dinner! Keep building cool stuff..."
                    className="w-full px-3.5 py-2.5 text-sm bg-[#FAFAFA] border border-[#D4D4D8] rounded-lg focus:outline-none focus:border-[#D97706] focus:bg-white resize-none"
                  />
                </div>
              </div>

              {/* Direct Bachs Payment Channel Selector */}
              <div className="space-y-3">
                <span className="block text-sm font-medium text-[#18181B]">
                  Send Directly to Nomso’s Account
                </span>

                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setPaymentMethod('bachs_transfer')}
                    className={`px-3 py-2.5 rounded-lg border text-xs font-medium flex flex-col items-center gap-1.5 transition-colors ${
                      paymentMethod === 'bachs_transfer'
                        ? 'border-[#D97706] bg-[#FFFBEB] text-[#92400E]'
                        : 'border-[#E4E4E7] bg-white text-[#52525B] hover:text-[#18181B]'
                    }`}
                  >
                    <Landmark className="w-4 h-4" />
                    <span className="whitespace-nowrap">Bank Transfer</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setPaymentMethod('bachs_link')}
                    className={`px-3 py-2.5 rounded-lg border text-xs font-medium flex flex-col items-center gap-1.5 transition-colors ${
                      paymentMethod === 'bachs_link'
                        ? 'border-[#D97706] bg-[#FFFBEB] text-[#92400E]'
                        : 'border-[#E4E4E7] bg-white text-[#52525B] hover:text-[#18181B]'
                    }`}
                  >
                    <Link2 className="w-4 h-4" />
                    <span className="whitespace-nowrap">Bachs Link</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setPaymentMethod('bachs_checkout')}
                    className={`px-3 py-2.5 rounded-lg border text-xs font-medium flex flex-col items-center gap-1.5 transition-colors ${
                      paymentMethod === 'bachs_checkout'
                        ? 'border-[#D97706] bg-[#FFFBEB] text-[#92400E]'
                        : 'border-[#E4E4E7] bg-white text-[#52525B] hover:text-[#18181B]'
                    }`}
                  >
                    <CreditCard className="w-4 h-4" />
                    <span className="whitespace-nowrap">Card / Checkout</span>
                  </button>
                </div>

                {paymentMethod === 'bachs_transfer' && (
                  <div className="bg-[#FAFAFA] border border-[#E4E4E7] rounded-xl p-4 space-y-3 text-sm">
                    {profile.bachsAccountNumber ? (
                      <>
                        <div className="flex items-center justify-between gap-3">
                          <div>
                            <p className="text-xs text-[#71717A]">
                              {profile.bachsBankName || 'OPAY'}
                            </p>
                            <p className="font-mono text-lg font-medium text-[#18181B] tabular-nums mt-0.5">
                              {profile.bachsAccountNumber}
                            </p>
                            <p className="text-xs text-[#52525B]">
                              {profile.bachsAccountName || profile.displayName}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              handleCopy('acct', profile.bachsAccountNumber)
                            }
                            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white border border-[#E4E4E7] rounded-lg hover:bg-[#F4F4F5] shrink-0"
                          >
                            {copiedKey === 'acct' ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-[#15803D]" />
                                <span>Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" />
                                <span>Copy</span>
                              </>
                            )}
                          </button>
                        </div>

                        <div className="pt-2.5 border-t border-[#E4E4E7] flex items-center justify-between text-xs">
                          <span className="text-[#71717A]">
                            Transfer Reference (use in narration)
                          </span>
                          <span className="font-mono font-medium text-[#18181B]">
                            {paymentRef}
                          </span>
                        </div>
                      </>
                    ) : (
                      <p className="text-xs text-[#52525B] leading-relaxed">
                        Nomso hasn’t entered a bank account number in Creator
                        Studio yet. You can still post your meal pledge below or
                        check the Bachs Link tab.
                      </p>
                    )}
                  </div>
                )}

                {paymentMethod === 'bachs_link' && (
                  <div className="bg-[#FAFAFA] border border-[#E4E4E7] rounded-xl p-4 space-y-3 text-xs text-[#52525B]">
                    {profile.bachsPaymentLink ? (
                      <>
                        <div className="flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-[#71717A]">
                              Connected Bachs Food Table Link
                            </p>
                            <p className="font-mono text-[#18181B] truncate mt-0.5">
                              {profile.bachsPaymentLink}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              handleCopy(
                                'amt',
                                String(currency === 'USD' ? totalUsd : Math.round(totalNgn))
                              )
                            }
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 font-mono text-xs font-medium bg-white border border-[#E4E4E7] rounded-lg hover:bg-[#F4F4F5] shrink-0"
                          >
                            {copiedKey === 'amt' ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-[#15803D]" />
                                <span>Copied {formatCurrency(totalNgn, totalUsd, currency)}</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" />
                                <span>Copy {formatCurrency(totalNgn, totalUsd, currency)}</span>
                              </>
                            )}
                          </button>
                        </div>
                        <p className="leading-relaxed">
                          Post your meal note below, then open the Bachs link to
                          enter{' '}
                          <span className="font-mono font-medium text-[#18181B]">
                            {formatCurrency(totalNgn, totalUsd, currency)}
                          </span>{' '}
                          and pay directly.
                        </p>
                        <a
                          href={profile.bachsPaymentLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 font-medium text-[#B45309] hover:underline"
                        >
                          <span>Open Bachs Checkout Now</span>
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      </>
                    ) : (
                      <p className="leading-relaxed">
                        Nomso hasn’t added a Bachs payment link in Creator Studio
                        yet. You can use Bank Transfer or post a meal treat note.
                      </p>
                    )}
                  </div>
                )}

                {paymentMethod === 'bachs_checkout' && (
                  <div className="bg-[#FAFAFA] border border-[#E4E4E7] rounded-xl p-4 text-xs text-[#52525B] leading-relaxed">
                    {hostedCheckoutAvailable
                      ? 'Redirects directly to Bachs Hosted Checkout for card, Naira transfer, mobile money, or stablecoin settlement.'
                      : 'Hosted API checkout requires BACHS_SECRET_KEY on the server. Use Bachs Bank Transfer or Bachs Link for instant direct settlement.'}
                  </div>
                )}
              </div>

              {errorMsg && (
                <div className="flex items-start gap-2 p-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#B91C1C]">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full px-5 py-3.5 text-sm font-medium text-white bg-[#D97706] hover:bg-[#B45309] disabled:opacity-60 rounded-lg transition-colors min-h-[48px]"
              >
                {submitting
                  ? 'Posting Treat...'
                  : paymentMethod === 'bachs_transfer'
                    ? `I’ve Sent ${formatCurrency(totalNgn, totalUsd, currency)} · Post to Wall`
                    : paymentMethod === 'bachs_link'
                      ? `Post Treat & Open Bachs Link`
                      : `Pay ${formatCurrency(totalNgn, totalUsd, currency)} via Bachs`}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
