import { useState, useEffect, useRef, type FormEvent, type ChangeEvent } from 'react';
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
  Upload,
  ImageIcon,
  Trash2,
} from 'lucide-react';
import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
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
  onCurrencyChange?: (code: CurrencyCode) => void;
  onUpdateQty: (itemId: string, delta: number) => void;
  onSetCustomAmount: (amountNgn: number) => void;
  onClearCustomAmount: () => void;
  onSuccessComplete: () => void;
}

type PaymentMethodTab = 'bachs_transfer' | 'bachs_link';

function generateGiftId(): string {
  const randomPart = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `gift_${Date.now()}_${randomPart}`;
}

function generateReference(): string {
  return `NOMSO-${Math.floor(1000 + Math.random() * 9000)}`;
}

interface ReceiptProofDraft {
  imageData: string;
  fileName: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
}

async function compressReceiptImage(file: File): Promise<ReceiptProofDraft> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose an image screenshot (JPG, PNG, or WebP).');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not read that image file.'));
      el.src = objectUrl;
    });

    const renderScaled = (maxDim: number, quality: number): string => {
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height, 1));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Unable to process screenshot image.');
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      return canvas.toDataURL('image/jpeg', quality);
    };

    let dataUrl = renderScaled(1080, 0.78);
    if (dataUrl.length > 440_000) {
      dataUrl = renderScaled(780, 0.62);
    }
    if (dataUrl.length > 480_000) {
      dataUrl = renderScaled(600, 0.52);
    }
    if (dataUrl.length > 495_000) {
      throw new Error('Screenshot is too large. Please crop or use a smaller image.');
    }

    return {
      imageData: dataUrl,
      fileName: (file.name || 'payment-receipt.jpg').slice(0, 120),
      mimeType: 'image/jpeg',
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function TreatCheckoutDrawer({
  open,
  onClose,
  basket,
  customAmountNgn,
  currency,
  profile,
  onCurrencyChange,
  onUpdateQty,
  onSetCustomAmount,
  onClearCustomAmount,
  onSuccessComplete,
}: TreatCheckoutDrawerProps) {
  const [supporterName, setSupporterName] = useState('');
  const [drawerCustomInput, setDrawerCustomInput] = useState(
    currency === 'USD' ? '5' : '1000'
  );
  const [note, setNote] = useState('');
  const [paymentMethod, setPaymentMethod] =
    useState<PaymentMethodTab>('bachs_transfer');
  const [paymentRef, setPaymentRef] = useState(() => generateReference());
  const [receiptProof, setReceiptProof] = useState<ReceiptProofDraft | null>(null);
  const [processingImage, setProcessingImage] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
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
      setDrawerCustomInput(currency === 'USD' ? '5' : '1000');
      if (profile.bachsAccountNumber) {
        setPaymentMethod('bachs_transfer');
      } else if (profile.bachsPaymentLink) {
        setPaymentMethod('bachs_link');
      }
    }
  }, [open, currency, profile.bachsAccountNumber, profile.bachsPaymentLink]);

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

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    setProcessingImage(true);
    try {
      const processed = await compressReceiptImage(file);
      setReceiptProof(processed);
    } catch (err) {
      setReceiptProof(null);
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to attach that screenshot.'
      );
    } finally {
      setProcessingImage(false);
      if (e.target) e.target.value = '';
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
    if (!receiptProof) {
      setErrorMsg(
        'Please upload a screenshot of your OPAY or Bachs payment receipt before marking this meal as bought.'
      );
      return;
    }

    const cleanNote = note.trim().slice(0, 280);
    const giftId = generateGiftId();
    const safeRef = paymentRef.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || generateReference();

    setSubmitting(true);
    try {
      const senderUid = auth.currentUser?.uid || 'guest';
      const now = serverTimestamp();
      const giftPayload = {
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
        createdAt: now,
        updatedAt: now,
      };

      const proofPayload = {
        giftId,
        imageData: receiptProof.imageData,
        fileName: receiptProof.fileName,
        mimeType: receiptProof.mimeType,
        senderUid,
        createdAt: now,
      };

      const batch = writeBatch(db);
      batch.set(doc(db, 'mealGifts', giftId), giftPayload);
      batch.set(doc(db, 'mealReceiptProofs', giftId), proofPayload);

      const path = `mealGifts/${giftId}`;
      try {
        await batch.commit();
      } catch (fsErr) {
        handleFirestoreError(fsErr, OperationType.CREATE, path);
      }

      setReceipt({
        reference: safeRef,
        supporterName: cleanName,
        dishSummary,
        totalNgn,
        totalUsd,
        method: paymentMethod,
      });
      setReceiptProof(null);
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
    setReceiptProof(null);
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
                    Proof Sent · Pending Verification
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
                    Your order ({receipt.dishSummary}) for{' '}
                    <span className="font-mono font-medium text-[#18181B] tabular-nums">
                      {formatCurrency(receipt.totalNgn, receipt.totalUsd, currency)}
                    </span>{' '}
                    and payment screenshot have been sent to Nomso for manual verification.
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
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="drawer-custom-amount"
                    className="block text-sm font-medium text-[#18181B]"
                  >
                    Send Custom Amount ({currency === 'USD' ? 'USD $, min $1' : 'NGN ₦, min 1,000'})
                  </label>
                  {onCurrencyChange && (
                    <div className="inline-flex items-center p-0.5 bg-white border border-[#E4E4E7] rounded-md">
                      {(['NGN', 'USD'] as CurrencyCode[]).map((code) => (
                        <button
                          key={code}
                          type="button"
                          onClick={() => {
                            onCurrencyChange(code);
                            setErrorMsg(null);
                            setDrawerCustomInput(code === 'USD' ? '5' : '1000');
                          }}
                          className={`px-2 py-0.5 font-mono text-[11px] font-medium rounded ${
                            currency === code
                              ? 'bg-[#18181B] text-white'
                              : 'text-[#52525B]'
                          }`}
                        >
                          {code === 'NGN' ? '₦' : '$'}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <div className="flex gap-2">
                  <input
                    id="drawer-custom-amount"
                    type="number"
                    min={currency === 'USD' ? 1 : 1000}
                    step={currency === 'USD' ? 'any' : 100}
                    value={drawerCustomInput}
                    onChange={(e) => setDrawerCustomInput(e.target.value)}
                    className="flex-1 min-h-[44px] px-3.5 font-mono text-sm bg-white border border-[#D4D4D8] rounded-lg focus:outline-none focus:border-[#D97706]"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const val = Number(drawerCustomInput);
                      if (currency === 'USD') {
                        if (!Number.isFinite(val) || val < 1) {
                          setErrorMsg('Minimum dollar amount is $1.');
                          return;
                        }
                        setErrorMsg(null);
                        onSetCustomAmount(Math.round(val * 1500));
                        return;
                      }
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
              <div className="space-y-2">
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
                {totalNgn > 0 && totalNgn < 1000 && (
                  <p className="text-xs text-[#B45309] bg-[#FFFBEB] border border-[#FDE68A] rounded-lg px-3 py-2">
                    Minimum treat transfer is ₦1,000 — tap <strong>+</strong> to add another drink or pair with a meal.
                  </p>
                )}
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

                <div className="grid grid-cols-2 gap-2.5">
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
                        Nomso hasn’t added a Bachs payment link yet. You can
                        use Bank Transfer or post a meal treat note.
                      </p>
                    )}
                  </div>
                )}

              </div>

              {/* Required Payment Screenshot Proof */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="receipt-proof-upload"
                    className="block text-sm font-medium text-[#18181B]"
                  >
                    Upload Payment Screenshot
                  </label>
                  <span className="text-[11px] font-medium text-[#B45309]">
                    Required before marking bought
                  </span>
                </div>
                <p className="text-xs text-[#52525B] leading-relaxed">
                  After sending{' '}
                  <span className="font-mono font-medium text-[#18181B]">
                    {formatCurrency(totalNgn, totalUsd, currency)}
                  </span>{' '}
                  to Nomso’s OPAY or Bachs link, attach your transfer receipt
                  screenshot so Nomso can confirm it.
                </p>

                <input
                  ref={fileInputRef}
                  id="receipt-proof-upload"
                  type="file"
                  accept="image/*"
                  onChange={handleFileChange}
                  className="sr-only"
                />

                {receiptProof ? (
                  <div className="bg-[#FAFAFA] border border-[#E4E4E7] rounded-xl p-3 space-y-3">
                    <div className="rounded-lg overflow-hidden border border-[#E4E4E7] bg-white">
                      <img
                        src={receiptProof.imageData}
                        alt="Uploaded payment receipt screenshot"
                        className="w-full max-h-56 object-contain mx-auto"
                      />
                    </div>
                    <div className="flex items-center justify-between gap-3 text-xs">
                      <span className="inline-flex items-center gap-1.5 text-[#15803D] font-medium truncate">
                        <Check className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">{receiptProof.fileName}</span>
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="px-2.5 py-1.5 font-medium text-[#18181B] bg-white border border-[#E4E4E7] rounded-md hover:bg-[#F4F4F5]"
                        >
                          Replace
                        </button>
                        <button
                          type="button"
                          onClick={() => setReceiptProof(null)}
                          aria-label="Remove uploaded screenshot"
                          className="p-1.5 text-[#71717A] hover:text-[#B91C1C] bg-white border border-[#E4E4E7] rounded-md"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={processingImage}
                    className="w-full border border-dashed border-[#D4D4D8] hover:border-[#D97706] bg-[#FAFAFA] hover:bg-[#FFFBEB]/40 rounded-xl px-4 py-6 flex flex-col items-center justify-center gap-2 text-center transition-colors"
                  >
                    <div className="w-10 h-10 rounded-full bg-white border border-[#E4E4E7] flex items-center justify-center text-[#18181B]">
                      {processingImage ? (
                        <ImageIcon className="w-4 h-4 animate-pulse" />
                      ) : (
                        <Upload className="w-4 h-4" />
                      )}
                    </div>
                    <div className="space-y-0.5">
                      <p className="text-xs font-medium text-[#18181B]">
                        {processingImage
                          ? 'Preparing screenshot...'
                          : 'Tap to upload OPAY / Bachs receipt screenshot'}
                      </p>
                      <p className="text-[11px] text-[#71717A]">
                        PNG, JPG, or WebP from your phone gallery
                      </p>
                    </div>
                  </button>
                )}
              </div>

              {errorMsg && (
                <div className="flex items-start gap-2 p-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#B91C1C]">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <div className="space-y-2">
                <button
                  type="submit"
                  disabled={submitting || processingImage}
                  className={`w-full px-5 py-3.5 text-sm font-medium text-white rounded-lg transition-colors min-h-[48px] ${
                    receiptProof
                      ? 'bg-[#D97706] hover:bg-[#B45309]'
                      : 'bg-[#71717A] hover:bg-[#52525B]'
                  } disabled:opacity-60`}
                >
                  {submitting
                    ? 'Submitting Proof...'
                    : `Mark as Bought (${formatCurrency(totalNgn, totalUsd, currency)})`}
                </button>
                {!receiptProof && (
                  <p className="text-[11px] text-center text-[#71717A]">
                    Attach your payment screenshot above to complete your order
                  </p>
                )}
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
