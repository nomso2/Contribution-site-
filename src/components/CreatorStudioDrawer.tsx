import { useState, useEffect, type FormEvent } from 'react';
import {
  X,
  Check,
  AlertCircle,
  LogOut,
  Plus,
  CheckCircle2,
  Landmark,
  Utensils,
  MessageSquareHeart,
  UserCheck,
  Trash2,
  RefreshCw,
  Eye,
} from 'lucide-react';
import { signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  doc,
  setDoc,
  updateDoc,
  deleteDoc,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import {
  ADMIN_EMAIL,
  auth,
  db,
  googleProvider,
  OperationType,
  handleFirestoreError,
} from '../lib/firebase';
import {
  DEFAULT_MENU_ITEMS,
  formatCurrency,
  type CreatorProfile,
  type CurrencyCode,
  type MealGift,
  type MealReceiptProof,
  type MenuCategory,
  type MenuItem,
} from '../data/nomsoDefaults';

interface CreatorStudioDrawerProps {
  open: boolean;
  onClose: () => void;
  user: User | null;
  profile: CreatorProfile;
  menuItems: MenuItem[];
  gifts: MealGift[];
  proofsByGiftId: Record<string, MealReceiptProof>;
  hasFirestoreMenu: boolean;
}

type StudioTab = 'bachs' | 'profile' | 'menu' | 'receipts';

const CATEGORIES: MenuCategory[] = [
  'Signature',
  'Grill & Sides',
  'Breakfast & Malt',
  'Late Night',
  'Drinks',
];

export function CreatorStudioDrawer({
  open,
  onClose,
  user,
  profile,
  menuItems,
  gifts,
  proofsByGiftId,
  hasFirestoreMenu,
}: CreatorStudioDrawerProps) {
  const [tab, setTab] = useState<StudioTab>('bachs');
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeProofGiftId, setActiveProofGiftId] = useState<string | null>(null);

  // Form states synced with profile
  const [formProfile, setFormProfile] = useState<CreatorProfile>(profile);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});

  // New dish form
  const [newDishTitle, setNewDishTitle] = useState('');
  const [newDishCategory, setNewDishCategory] =
    useState<MenuCategory>('Signature');
  const [newDishDesc, setNewDishDesc] = useState('');
  const [newDishPriceNgn, setNewDishPriceNgn] = useState('7000');
  const [newDishPriceUsd, setNewDishPriceUsd] = useState('5');
  const [newDishPrepNote, setNewDishPrepNote] = useState('Chef pick');

  // Manual verified payment recorder
  const [recSupporter, setRecSupporter] = useState('');
  const [recAmountNgn, setRecAmountNgn] = useState('1000');
  const [recDishSummary, setRecDishSummary] = useState('OPAY Direct Transfer');
  const [recMethod, setRecMethod] = useState<'bachs_transfer' | 'bachs_link'>('bachs_transfer');
  const [recNote, setRecNote] = useState('');

  useEffect(() => {
    setFormProfile(profile);
  }, [profile]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  if (!open) return null;

  const isNomsoAdmin =
    Boolean(user?.emailVerified) &&
    user?.email === ADMIN_EMAIL;

  const handleSignIn = async () => {
    setErrorMsg(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Google sign-in could not complete.'
      );
    }
  };

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);

    if (
      formProfile.bachsPaymentLink &&
      !/^https?:\/\/.+/i.test(formProfile.bachsPaymentLink.trim())
    ) {
      setErrorMsg('Bachs payment link must start with https:// or http://');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        handle: 'nomso',
        displayName: formProfile.displayName.trim().slice(0, 60) || 'Nomso',
        headline:
          formProfile.headline.trim().slice(0, 140) || 'Food Table',
        bio:
          formProfile.bio.trim().slice(0, 500) ||
          'Hi Dear😊,\nPick a dish from my real cravings menu below, attach a quick note, and feel free to send to this account.',
        location: formProfile.location.trim().slice(0, 80) || 'Lagos, Nigeria',
        weeklyGoalNgn: Math.max(1000, Number(formProfile.weeklyGoalNgn) || 100000),
        baseMealsCount: 0,
        baseRaisedNgn: 0,
        bachsPaymentLink: formProfile.bachsPaymentLink.trim().slice(0, 300),
        bachsAccountNumber: formProfile.bachsAccountNumber.trim().slice(0, 24),
        bachsBankName: formProfile.bachsBankName.trim().slice(0, 80),
        bachsAccountName: formProfile.bachsAccountName.trim().slice(0, 80),
        preferredCurrency: (formProfile.preferredCurrency === 'USD'
          ? 'USD'
          : 'NGN') as CurrencyCode,
        updatedAt: serverTimestamp(),
      };

      try {
        await setDoc(doc(db, 'creators', 'nomso'), payload);
      } catch (fsErr) {
        handleFirestoreError(fsErr, OperationType.WRITE, 'creators/nomso');
      }
      setStatusMsg('Saved directly to Nomso’s storefront.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleSeedDefaultMenu = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    setSaving(true);
    try {
      const batch = writeBatch(db);
      for (const item of DEFAULT_MENU_ITEMS) {
        batch.set(doc(db, 'menuItems', item.id), {
          title: item.title,
          category: item.category,
          description: item.description,
          priceNgn: item.priceNgn,
          priceUsd: item.priceUsd,
          prepNote: item.prepNote,
          imageUrl: item.imageUrl,
          available: item.available,
          sortOrder: item.sortOrder,
          updatedAt: serverTimestamp(),
        });
      }
      try {
        await batch.commit();
      } catch (fsErr) {
        handleFirestoreError(fsErr, OperationType.WRITE, 'menuItems');
      }
      setStatusMsg('Default 5-dish menu published to Firestore.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to seed menu.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleItemAvailability = async (item: MenuItem) => {
    setErrorMsg(null);
    try {
      await setDoc(doc(db, 'menuItems', item.id), {
        title: item.title,
        category: item.category,
        description: item.description,
        priceNgn: item.priceNgn,
        priceUsd: item.priceUsd,
        prepNote: item.prepNote,
        imageUrl: item.imageUrl,
        available: !item.available,
        sortOrder: item.sortOrder,
        updatedAt: serverTimestamp(),
      });
    } catch (fsErr) {
      handleFirestoreError(fsErr, OperationType.UPDATE, `menuItems/${item.id}`);
    }
  };

  const handleAddDish = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);

    const cleanTitle = newDishTitle.trim().slice(0, 80);
    const cleanDesc = newDishDesc.trim().slice(0, 220);
    const ngn = Math.max(500, Number(newDishPriceNgn) || 500);
    const usd = Math.max(0.3, Number(newDishPriceUsd) || 0.4);

    if (cleanTitle.length < 2 || cleanDesc.length < 5) {
      setErrorMsg('Enter a dish title and short appetizing description.');
      return;
    }

    const slug = `${cleanTitle
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .slice(0, 32)}_${Date.now().toString(36)}`;

    setSaving(true);
    try {
      try {
        await setDoc(doc(db, 'menuItems', slug), {
          title: cleanTitle,
          category: newDishCategory,
          description: cleanDesc,
          priceNgn: ngn,
          priceUsd: usd,
          prepNote: newDishPrepNote.trim().slice(0, 80) || 'Fresh addition',
          imageUrl: '',
          available: true,
          sortOrder: menuItems.length + 1,
          updatedAt: serverTimestamp(),
        });
      } catch (fsErr) {
        handleFirestoreError(fsErr, OperationType.CREATE, `menuItems/${slug}`);
      }
      setNewDishTitle('');
      setNewDishDesc('');
      setStatusMsg(`Added "${cleanTitle}" to your live menu.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to add dish.');
    } finally {
      setSaving(false);
    }
  };

  const handleVerifyAndReply = async (gift: MealGift, markVerified: boolean) => {
    setErrorMsg(null);
    const reply = (replyDrafts[gift.id] ?? gift.creatorReply).trim().slice(0, 280);
    try {
      await updateDoc(doc(db, 'mealGifts', gift.id), {
        status: markVerified ? 'verified' : gift.status,
        creatorReply: reply,
        updatedAt: serverTimestamp(),
      });
      setStatusMsg(`Updated receipt ${gift.paymentReference}.`);
    } catch (fsErr) {
      handleFirestoreError(fsErr, OperationType.UPDATE, `mealGifts/${gift.id}`);
    }
  };

  const handleDeleteReceipt = async (gift: MealGift) => {
    setErrorMsg(null);
    try {
      await deleteDoc(doc(db, 'mealGifts', gift.id));
      await deleteDoc(doc(db, 'mealReceiptProofs', gift.id)).catch(() => {});
      if (activeProofGiftId === gift.id) {
        setActiveProofGiftId(null);
      }
      setStatusMsg(`Removed entry ${gift.paymentReference}.`);
    } catch (fsErr) {
      handleFirestoreError(fsErr, OperationType.DELETE, `mealGifts/${gift.id}`);
    }
  };

  const handleRecordVerifiedPayment = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);

    const cleanName = recSupporter.trim().slice(0, 60);
    const ngn = Math.round(Number(recAmountNgn));
    if (!cleanName) {
      setErrorMsg('Enter the sender name to record this payment.');
      return;
    }
    if (!Number.isFinite(ngn) || ngn < 1000) {
      setErrorMsg('Minimum recorded payment amount is ₦1,000.');
      return;
    }

    const giftId = `gift_${Date.now()}_${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
    const ref = `VER-${Math.floor(1000 + Math.random() * 9000)}`;
    const usd = Number(Math.max(0.5, Math.round((ngn / 1500) * 100) / 100).toFixed(2));
    const dishLabel = recDishSummary.trim().slice(0, 160) || 'Meal Treat';

    setSaving(true);
    try {
      try {
        await setDoc(doc(db, 'mealGifts', giftId), {
          supporterName: cleanName,
          dishSummary: dishLabel,
          dishIds: ['custom_treat'],
          amountNgn: ngn,
          amountUsd: usd,
          currency: 'NGN',
          paymentMethod: recMethod,
          paymentReference: ref,
          note: recNote.trim().slice(0, 280),
          status: 'verified',
          creatorReply: '',
          cheersCount: 0,
          senderUid: user?.uid || 'guest',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (fsErr) {
        handleFirestoreError(fsErr, OperationType.CREATE, `mealGifts/${giftId}`);
      }
      setRecSupporter('');
      setRecNote('');
      setRecAmountNgn('1000');
      setStatusMsg(`Recorded verified ₦${ngn.toLocaleString('en-NG')} payment from ${cleanName}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to record payment.');
    } finally {
      setSaving(false);
    }
  };

  const handleSyncFromBachs = async () => {
    if (!user) return;
    setErrorMsg(null);
    setStatusMsg(null);
    setSaving(true);
    try {
      const idToken = await user.getIdToken();
      const resp = await fetch('/api/bachs/payments', {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      const data = (await resp.json()) as {
        configured?: boolean;
        message?: string;
        error?: string;
        payments?: Array<{
          id: string;
          reference: string;
          status: string;
          currency: string;
          amountNgn: number;
          supporterName: string;
          description: string;
        }>;
      };

      if (!data.configured) {
        setErrorMsg(
          data.message ||
            'Add BACHS_SECRET_KEY in Render or AI Studio Secrets to sync Bachs payments.'
        );
        return;
      }
      if (!resp.ok || data.error) {
        setErrorMsg(data.error || 'Could not fetch payments from Bachs.');
        return;
      }

      const existingRefs = new Set(gifts.map((g) => g.paymentReference));
      const succeeded = (data.payments || []).filter((p) => {
        const s = p.status.toLowerCase();
        return (
          (s === 'succeeded' || s === 'paid' || s === 'completed' || s === 'success') &&
          p.amountNgn >= 1000
        );
      });

      let importedCount = 0;
      for (const p of succeeded) {
        const cleanRef =
          p.reference.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || `BACHS_${Date.now()}`;
        if (existingRefs.has(cleanRef)) continue;
        const giftId = `bachs_${cleanRef.slice(0, 40)}_${Date.now().toString(36)}`;
        const usd = Number(
          Math.max(0.5, Math.round((p.amountNgn / 1500) * 100) / 100).toFixed(2)
        );
        await setDoc(doc(db, 'mealGifts', giftId), {
          supporterName: p.supporterName || 'Bachs Supporter',
          dishSummary: p.description || 'Bachs Payment',
          dishIds: ['custom_treat'],
          amountNgn: p.amountNgn,
          amountUsd: usd,
          currency: p.currency === 'USD' ? 'USD' : 'NGN',
          paymentMethod: 'bachs_link',
          paymentReference: cleanRef,
          note: '',
          status: 'verified',
          creatorReply: '',
          cheersCount: 0,
          senderUid: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        importedCount += 1;
      }

      setStatusMsg(
        importedCount > 0
          ? `Synced ${importedCount} verified Bachs ${importedCount === 1 ? 'payment' : 'payments'} to your front-end total.`
          : 'Bachs is up to date — no new paid transactions to import.'
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to sync from Bachs.'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#18181B]/60"
      role="dialog"
      aria-modal="true"
      aria-labelledby="creator-studio-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-white h-full overflow-y-auto border-l border-[#E4E4E7] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 z-10 bg-white/95 backdrop-blur-sm px-6 py-4 border-b border-[#E4E4E7] flex items-center justify-between gap-4">
          <div>
            <h2
              id="creator-studio-title"
              className="font-display text-xl font-semibold text-[#18181B]"
            >
              Creator Studio &amp; Bachs Setup
            </h2>
            <p className="text-xs text-[#71717A] mt-0.5">
              Connect your Bachs account, update dishes, and thank friends
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close creator studio"
            className="inline-flex items-center justify-center w-10 h-10 rounded-lg border border-[#E4E4E7] text-[#18181B] hover:bg-[#F4F4F5]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 flex-1 space-y-6">
          {!user ? (
            <div className="bg-[#FAFAFA] border border-[#E4E4E7] rounded-xl p-8 text-center space-y-4">
              <h3 className="font-display text-2xl font-semibold text-[#18181B]">
                Sign in as Nomso
              </h3>
              <p className="text-sm text-[#52525B] max-w-md mx-auto leading-relaxed">
                Sign in with the owner Google account to link your OPAY bank
                account or Bachs payment link, manage dishes, and verify
                supporter transfers.
              </p>
              <button
                type="button"
                onClick={handleSignIn}
                className="inline-flex items-center justify-center gap-2 px-6 py-3 text-sm font-medium text-white bg-[#18181B] hover:bg-[#27272A] rounded-lg min-h-[44px]"
              >
                Sign in with Google
              </button>
              {errorMsg && (
                <p className="text-xs text-[#B91C1C] mt-2">{errorMsg}</p>
              )}
            </div>
          ) : !isNomsoAdmin ? (
            <div className="bg-[#FAFAFA] border border-[#E4E4E7] rounded-xl p-8 space-y-4">
              <p className="text-sm text-[#52525B]">
                Signed in as <span className="font-medium text-[#18181B]">{user.email}</span>.
                Creator Studio editing is restricted to the page owner.
              </p>
              <button
                type="button"
                onClick={() => signOut(auth)}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-[#18181B] bg-white border border-[#E4E4E7] rounded-lg hover:bg-[#F4F4F5]"
              >
                <LogOut className="w-4 h-4" />
                <span>Sign Out</span>
              </button>
            </div>
          ) : (
            <>
              {/* Account Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#E4E4E7]">
                <div className="flex items-center gap-2 text-xs text-[#52525B]">
                  <UserCheck className="w-4 h-4 text-[#15803D]" />
                  <span>Verified owner: {user.email}</span>
                </div>
                <button
                  type="button"
                  onClick={() => signOut(auth)}
                  className="inline-flex items-center gap-1.5 text-xs text-[#52525B] hover:text-[#18181B]"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign Out</span>
                </button>
              </div>

              {/* Studio Navigation Tabs */}
              <div className="flex flex-wrap gap-1.5 p-1 bg-[#F4F4F5] rounded-lg">
                <button
                  type="button"
                  onClick={() => {
                    setTab('bachs');
                    setStatusMsg(null);
                    setErrorMsg(null);
                  }}
                  className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md whitespace-nowrap ${
                    tab === 'bachs'
                      ? 'bg-white text-[#18181B] shadow-sm'
                      : 'text-[#52525B] hover:text-[#18181B]'
                  }`}
                >
                  <Landmark className="w-3.5 h-3.5" />
                  <span>Bachs Account</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTab('profile');
                    setStatusMsg(null);
                    setErrorMsg(null);
                  }}
                  className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md whitespace-nowrap ${
                    tab === 'profile'
                      ? 'bg-white text-[#18181B] shadow-sm'
                      : 'text-[#52525B] hover:text-[#18181B]'
                  }`}
                >
                  <span>Profile &amp; Goal</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTab('menu');
                    setStatusMsg(null);
                    setErrorMsg(null);
                  }}
                  className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md whitespace-nowrap ${
                    tab === 'menu'
                      ? 'bg-white text-[#18181B] shadow-sm'
                      : 'text-[#52525B] hover:text-[#18181B]'
                  }`}
                >
                  <Utensils className="w-3.5 h-3.5" />
                  <span>Menu ({menuItems.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTab('receipts');
                    setStatusMsg(null);
                    setErrorMsg(null);
                  }}
                  className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md whitespace-nowrap ${
                    tab === 'receipts'
                      ? 'bg-white text-[#18181B] shadow-sm'
                      : 'text-[#52525B] hover:text-[#18181B]'
                  }`}
                >
                  <MessageSquareHeart className="w-3.5 h-3.5" />
                  <span>Receipts ({gifts.length})</span>
                </button>
              </div>

              {statusMsg && (
                <div className="flex items-center gap-2 p-3 rounded-lg bg-[#F0FDF4] border border-[#BBF7D0] text-xs text-[#15803D]">
                  <Check className="w-4 h-4 shrink-0" />
                  <span>{statusMsg}</span>
                </div>
              )}

              {errorMsg && (
                <div className="flex items-center gap-2 p-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#B91C1C]">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {tab === 'bachs' && (
                <form onSubmit={handleSaveProfile} className="space-y-5">
                  <div className="bg-[#FAFAFA] border border-[#E4E4E7] rounded-xl p-4 text-xs text-[#52525B] leading-relaxed space-y-1.5">
                    <p className="font-medium text-[#18181B]">
                      How direct Bachs funding works
                    </p>
                    <p>
                      Paste your bank account details (such as OPAY) and/or your
                      Bachs Payment Link from your <span className="font-mono">bachs.io</span>{' '}
                      dashboard. Friends pay straight to you with zero middleman
                      delay.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-sm font-medium text-[#18181B] mb-1.5">
                        Bank Account Number
                      </label>
                      <input
                        type="text"
                        maxLength={24}
                        value={formProfile.bachsAccountNumber}
                        onChange={(e) =>
                          setFormProfile((p) => ({
                            ...p,
                            bachsAccountNumber: e.target.value,
                          }))
                        }
                        placeholder="e.g. 0123456789"
                        className="w-full min-h-[44px] px-3.5 py-2.5 font-mono text-sm bg-[#FAFAFA] border border-[#D4D4D8] rounded-lg focus:outline-none focus:border-[#D97706] focus:bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-[#18181B] mb-1.5">
                        Partner Bank Name
                      </label>
                      <input
                        type="text"
                        maxLength={80}
                        value={formProfile.bachsBankName}
                        onChange={(e) =>
                          setFormProfile((p) => ({
                            ...p,
                            bachsBankName: e.target.value,
                          }))
                        }
                        placeholder="e.g. OPAY"
                        className="w-full min-h-[44px] px-3.5 py-2.5 text-sm bg-[#FAFAFA] border border-[#D4D4D8] rounded-lg focus:outline-none focus:border-[#D97706] focus:bg-white"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-[#18181B] mb-1.5">
                      Account Name
                    </label>
                    <input
                      type="text"
                      maxLength={80}
                      value={formProfile.bachsAccountName}
                      onChange={(e) =>
                        setFormProfile((p) => ({
                          ...p,
                          bachsAccountName: e.target.value,
                        }))
                      }
                      placeholder="Chinomso Obunma"
                      className="w-full min-h-[44px] px-3.5 py-2.5 text-sm bg-[#FAFAFA] border border-[#D4D4D8] rounded-lg focus:outline-none focus:border-[#D97706] focus:bg-white"
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-[#18181B] mb-1.5">
                      Bachs Payment Link (Optional — for Card / USD / Mobile Money)
                    </label>
                    <input
                      type="url"
                      maxLength={300}
                      value={formProfile.bachsPaymentLink}
                      onChange={(e) =>
                        setFormProfile((p) => ({
                          ...p,
                          bachsPaymentLink: e.target.value,
                        }))
                      }
                      placeholder="https://sandbox-checkout.bachs.io/pay/pl_6981cfe64152"
                      className="w-full min-h-[44px] px-3.5 py-2.5 text-sm bg-[#FAFAFA] border border-[#D4D4D8] rounded-lg focus:outline-none focus:border-[#D97706] focus:bg-white"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={saving}
                    className="w-full px-5 py-3 text-sm font-medium text-white bg-[#D97706] hover:bg-[#B45309] rounded-lg min-h-[44px]"
                  >
                    {saving ? 'Saving Bachs Details...' : 'Save Bachs Receiving Details'}
                  </button>
                </form>
              )}

              {tab === 'profile' && (
                <form onSubmit={handleSaveProfile} className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-sm font-medium text-[#18181B] mb-1.5">
                        Display Name
                      </label>
                      <input
                        type="text"
                        maxLength={60}
                        value={formProfile.displayName}
                        onChange={(e) =>
                          setFormProfile((p) => ({
                            ...p,
                            displayName: e.target.value,
                          }))
                        }
                        className="w-full min-h-[44px] px-3.5 py-2.5 text-sm bg-[#FAFAFA] border border-[#D4D4D8] rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-[#18181B] mb-1.5">
                        Location
                      </label>
                      <input
                        type="text"
                        maxLength={80}
                        value={formProfile.location}
                        onChange={(e) =>
                          setFormProfile((p) => ({
                            ...p,
                            location: e.target.value,
                          }))
                        }
                        className="w-full min-h-[44px] px-3.5 py-2.5 text-sm bg-[#FAFAFA] border border-[#D4D4D8] rounded-lg"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-[#18181B] mb-1.5">
                      Headline
                    </label>
                    <input
                      type="text"
                      maxLength={140}
                      value={formProfile.headline}
                      onChange={(e) =>
                        setFormProfile((p) => ({ ...p, headline: e.target.value }))
                      }
                      className="w-full min-h-[44px] px-3.5 py-2.5 text-sm bg-[#FAFAFA] border border-[#D4D4D8] rounded-lg"
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-[#18181B] mb-1.5">
                      Bio
                    </label>
                    <textarea
                      rows={3}
                      maxLength={500}
                      value={formProfile.bio}
                      onChange={(e) =>
                        setFormProfile((p) => ({ ...p, bio: e.target.value }))
                      }
                      className="w-full px-3.5 py-2.5 text-sm bg-[#FAFAFA] border border-[#D4D4D8] rounded-lg"
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-[#18181B] mb-1.5">
                      Weekly Meal Goal (NGN ₦)
                    </label>
                    <input
                      type="number"
                      min={1000}
                      value={formProfile.weeklyGoalNgn}
                      onChange={(e) =>
                        setFormProfile((p) => ({
                          ...p,
                          weeklyGoalNgn: Number(e.target.value),
                        }))
                      }
                      className="w-full min-h-[44px] px-3.5 py-2.5 font-mono text-sm bg-[#FAFAFA] border border-[#D4D4D8] rounded-lg"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={saving}
                    className="w-full px-5 py-3 text-sm font-medium text-white bg-[#18181B] hover:bg-[#27272A] rounded-lg min-h-[44px]"
                  >
                    {saving ? 'Saving Profile...' : 'Save Profile & Goal'}
                  </button>
                </form>
              )}

              {tab === 'menu' && (
                <div className="space-y-6">
                  <div className="bg-[#FFFBEB] border border-[#FDE68A] rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <p className="text-xs text-[#92400E] leading-relaxed">
                      {hasFirestoreMenu
                        ? 'Sync all 9 default menu dishes & drinks (including Fried Rice, Spaghetti, Fanta, and Table Water) to Firestore.'
                        : 'Publish the 9 starter food & drink items into Firestore so you can toggle availability anytime.'}
                    </p>
                    <button
                      type="button"
                      onClick={handleSeedDefaultMenu}
                      disabled={saving}
                      className="px-4 py-2 text-xs font-medium text-white bg-[#D97706] hover:bg-[#B45309] rounded-lg whitespace-nowrap shrink-0"
                    >
                      {hasFirestoreMenu ? 'Sync Default Menu' : 'Publish Starter Menu'}
                    </button>
                  </div>

                  {hasFirestoreMenu && (
                    <div className="divide-y divide-[#E4E4E7] border border-[#E4E4E7] rounded-xl">
                      {menuItems.map((item) => (
                        <div
                          key={item.id}
                          className="p-4 flex items-center justify-between gap-4"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-[#18181B] truncate">
                              {item.title}
                            </p>
                            <p className="font-mono text-xs text-[#71717A] tabular-nums">
                              ₦{item.priceNgn.toLocaleString()} · ${item.priceUsd} ·{' '}
                              {item.category}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleToggleItemAvailability(item)}
                            className={`px-3 py-1.5 text-xs font-medium rounded-lg border whitespace-nowrap shrink-0 ${
                              item.available
                                ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#15803D]'
                                : 'bg-[#F4F4F5] border-[#E4E4E7] text-[#52525B]'
                            }`}
                          >
                            {item.available ? 'Available' : 'Paused'}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  <form
                    onSubmit={handleAddDish}
                    className="bg-[#FAFAFA] border border-[#E4E4E7] rounded-xl p-5 space-y-4"
                  >
                    <h3 className="font-display text-base font-semibold text-[#18181B] flex items-center gap-2">
                      <Plus className="w-4 h-4" />
                      <span>Add a New Dish to Menu</span>
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <input
                        type="text"
                        maxLength={80}
                        value={newDishTitle}
                        onChange={(e) => setNewDishTitle(e.target.value)}
                        placeholder="Dish name (e.g. Peppered Snail)"
                        className="min-h-[42px] px-3 text-sm bg-white border border-[#D4D4D8] rounded-lg"
                      />
                      <select
                        value={newDishCategory}
                        onChange={(e) =>
                          setNewDishCategory(e.target.value as MenuCategory)
                        }
                        className="min-h-[42px] px-3 text-sm bg-white border border-[#D4D4D8] rounded-lg"
                      >
                        {CATEGORIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </div>
                    <textarea
                      rows={2}
                      maxLength={220}
                      value={newDishDesc}
                      onChange={(e) => setNewDishDesc(e.target.value)}
                      placeholder="Short description of why you love this dish..."
                      className="w-full px-3 py-2 text-sm bg-white border border-[#D4D4D8] rounded-lg"
                    />
                    <div className="grid grid-cols-3 gap-3">
                      <input
                        type="number"
                        min={500}
                        value={newDishPriceNgn}
                        onChange={(e) => setNewDishPriceNgn(e.target.value)}
                        placeholder="Price NGN (min 500)"
                        className="min-h-[42px] px-3 font-mono text-sm bg-white border border-[#D4D4D8] rounded-lg"
                      />
                      <input
                        type="number"
                        min={0.3}
                        step="0.1"
                        value={newDishPriceUsd}
                        onChange={(e) => setNewDishPriceUsd(e.target.value)}
                        placeholder="Price USD"
                        className="min-h-[42px] px-3 font-mono text-sm bg-white border border-[#D4D4D8] rounded-lg"
                      />
                      <input
                        type="text"
                        maxLength={80}
                        value={newDishPrepNote}
                        onChange={(e) => setNewDishPrepNote(e.target.value)}
                        placeholder="Prep note"
                        className="min-h-[42px] px-3 text-sm bg-white border border-[#D4D4D8] rounded-lg"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={saving}
                      className="px-4 py-2.5 text-sm font-medium text-white bg-[#18181B] hover:bg-[#27272A] rounded-lg"
                    >
                      Add Dish
                    </button>
                  </form>
                </div>
              )}

              {tab === 'receipts' && (
                <div className="space-y-5">
                  <div className="grid grid-cols-2 gap-3">
                    <div className="bg-[#F0FDF4] border border-[#BBF7D0] rounded-xl p-3.5">
                      <p className="text-[11px] text-[#15803D] font-medium">
                        Verified Payments
                      </p>
                      <p className="font-mono text-lg font-semibold text-[#18181B] tabular-nums mt-0.5">
                        ₦
                        {gifts
                          .filter((g) => g.status === 'verified')
                          .reduce((s, g) => s + g.amountNgn, 0)
                          .toLocaleString('en-NG')}
                      </p>
                    </div>
                    <div className="bg-[#FFFBEB] border border-[#FDE68A] rounded-xl p-3.5">
                      <p className="text-[11px] text-[#B45309] font-medium">
                        Pending Verification
                      </p>
                      <p className="font-mono text-lg font-semibold text-[#18181B] tabular-nums mt-0.5">
                        ₦
                        {gifts
                          .filter((g) => g.status !== 'verified')
                          .reduce((s, g) => s + g.amountNgn, 0)
                          .toLocaleString('en-NG')}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 bg-[#FAFAFA] border border-[#E4E4E7] rounded-xl p-3.5">
                    <p className="text-xs text-[#52525B]">
                      Pull paid transactions directly from your Bachs account using{' '}
                      <span className="font-mono text-[#18181B]">BACHS_SECRET_KEY</span>.
                    </p>
                    <button
                      type="button"
                      onClick={handleSyncFromBachs}
                      disabled={saving}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#18181B] hover:bg-[#27272A] rounded-lg whitespace-nowrap shrink-0"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Sync from Bachs</span>
                    </button>
                  </div>

                  <form
                    onSubmit={handleRecordVerifiedPayment}
                    className="bg-[#FAFAFA] border border-[#E4E4E7] rounded-xl p-4 space-y-3"
                  >
                    <p className="text-xs font-medium text-[#18181B]">
                      Record a Direct OPAY / Bachs Payment to Live Front-End Total
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <input
                        type="text"
                        maxLength={60}
                        value={recSupporter}
                        onChange={(e) => setRecSupporter(e.target.value)}
                        placeholder="Sender name"
                        className="min-h-[40px] px-3 text-xs bg-white border border-[#D4D4D8] rounded-lg"
                      />
                      <input
                        type="number"
                        min={1000}
                        value={recAmountNgn}
                        onChange={(e) => setRecAmountNgn(e.target.value)}
                        placeholder="Amount (min 1000)"
                        className="min-h-[40px] px-3 font-mono text-xs bg-white border border-[#D4D4D8] rounded-lg"
                      />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <input
                        type="text"
                        maxLength={160}
                        value={recDishSummary}
                        onChange={(e) => setRecDishSummary(e.target.value)}
                        placeholder="Dish or label (e.g. Smoky Party Jollof)"
                        className="min-h-[40px] px-3 text-xs bg-white border border-[#D4D4D8] rounded-lg"
                      />
                      <select
                        value={recMethod}
                        onChange={(e) =>
                          setRecMethod(
                            e.target.value === 'bachs_link'
                              ? 'bachs_link'
                              : 'bachs_transfer'
                          )
                        }
                        className="min-h-[40px] px-3 text-xs bg-white border border-[#D4D4D8] rounded-lg"
                      >
                        <option value="bachs_transfer">OPAY Bank Transfer</option>
                        <option value="bachs_link">Bachs Link</option>
                      </select>
                    </div>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        maxLength={280}
                        value={recNote}
                        onChange={(e) => setRecNote(e.target.value)}
                        placeholder="Optional note..."
                        className="flex-1 min-h-[40px] px-3 text-xs bg-white border border-[#D4D4D8] rounded-lg"
                      />
                      <button
                        type="submit"
                        disabled={saving}
                        className="px-4 py-2 text-xs font-medium text-white bg-[#D97706] hover:bg-[#B45309] rounded-lg whitespace-nowrap shrink-0"
                      >
                        + Add Verified Payment
                      </button>
                    </div>
                  </form>

                  {gifts.length === 0 ? (
                    <p className="text-sm text-[#71717A] py-8 text-center">
                      No supporter meal gifts recorded in Firestore yet.
                    </p>
                  ) : (
                    gifts.map((gift) => {
                      const proof = proofsByGiftId[gift.id];
                      return (
                        <div
                          key={gift.id}
                          className="bg-[#FAFAFA] border border-[#E4E4E7] rounded-xl p-4 space-y-3"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div>
                              <p className="text-sm font-medium text-[#18181B]">
                                {gift.supporterName} ·{' '}
                                <span className="font-mono tabular-nums">
                                  {formatCurrency(
                                    gift.amountNgn,
                                    gift.amountUsd,
                                    gift.currency
                                  )}
                                </span>
                              </p>
                              <p className="text-xs text-[#52525B]">
                                {gift.dishSummary} · Ref {gift.paymentReference}
                              </p>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <span
                                className={`inline-flex items-center gap-1 text-xs font-medium ${
                                  gift.status === 'verified'
                                    ? 'text-[#15803D]'
                                    : 'text-[#B45309]'
                                }`}
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                {gift.status === 'verified'
                                  ? 'Verified'
                                  : 'Pending'}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleDeleteReceipt(gift)}
                                aria-label={`Remove receipt ${gift.paymentReference}`}
                                className="p-1.5 rounded-md text-[#71717A] hover:text-[#B91C1C] hover:bg-white border border-transparent hover:border-[#E4E4E7]"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>

                          {gift.note && (
                            <p className="text-xs text-[#52525B] italic">
                              “{gift.note}”
                            </p>
                          )}

                          {proof ? (
                            <div className="flex items-center justify-between gap-3 bg-white border border-[#E4E4E7] rounded-lg p-2.5">
                              <div className="flex items-center gap-3 min-w-0">
                                <img
                                  src={proof.imageData}
                                  alt={`Payment proof from ${gift.supporterName}`}
                                  className="w-12 h-12 rounded-md object-cover border border-[#E4E4E7] shrink-0"
                                />
                                <div className="min-w-0">
                                  <p className="text-xs font-medium text-[#18181B]">
                                    Payment Screenshot Attached
                                  </p>
                                  <p className="text-[11px] text-[#71717A] truncate">
                                    {proof.fileName}
                                  </p>
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => setActiveProofGiftId(gift.id)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#18181B] bg-[#FAFAFA] hover:bg-[#F4F4F5] border border-[#E4E4E7] rounded-lg whitespace-nowrap shrink-0"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>View Proof</span>
                              </button>
                            </div>
                          ) : gift.status !== 'verified' ? (
                            <p className="text-[11px] text-[#B45309] bg-[#FFFBEB] border border-[#FDE68A] rounded-md px-2.5 py-1.5">
                              No payment screenshot attached (submitted before screenshot proof was required).
                            </p>
                          ) : null}

                          <div className="flex flex-col sm:flex-row gap-2">
                            <input
                              type="text"
                              maxLength={280}
                              value={replyDrafts[gift.id] ?? gift.creatorReply}
                              onChange={(e) =>
                                setReplyDrafts((d) => ({
                                  ...d,
                                  [gift.id]: e.target.value,
                                }))
                              }
                              placeholder="Write a quick thank-you note..."
                              className="flex-1 min-h-[38px] px-3 text-xs bg-white border border-[#D4D4D8] rounded-lg"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                handleVerifyAndReply(
                                  gift,
                                  gift.status !== 'verified'
                                )
                              }
                              className="px-3.5 py-2 text-xs font-medium text-white bg-[#18181B] hover:bg-[#27272A] rounded-lg whitespace-nowrap shrink-0"
                            >
                              {gift.status === 'verified'
                                ? 'Save Reply'
                                : 'Verify & Thank'}
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Payment Screenshot Lightbox Modal */}
      {activeProofGiftId && proofsByGiftId[activeProofGiftId] && (() => {
        const gift = gifts.find((g) => g.id === activeProofGiftId);
        const proof = proofsByGiftId[activeProofGiftId];
        return (
          <div
            className="fixed inset-0 z-[60] bg-black/75 flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Payment receipt screenshot"
            onClick={() => setActiveProofGiftId(null)}
          >
            <div
              className="bg-white rounded-xl max-w-lg w-full max-h-[90vh] overflow-y-auto border border-[#E4E4E7] p-4 sm:p-5 space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="font-display text-lg font-semibold text-[#18181B]">
                    {gift ? `${gift.supporterName} · ₦${gift.amountNgn.toLocaleString('en-NG')}` : 'Payment Screenshot'}
                  </h3>
                  {gift && (
                    <p className="text-xs text-[#52525B]">
                      {gift.dishSummary} · Ref {gift.paymentReference}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setActiveProofGiftId(null)}
                  aria-label="Close screenshot preview"
                  className="p-2 rounded-lg border border-[#E4E4E7] hover:bg-[#F4F4F5]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] overflow-hidden">
                <img
                  src={proof.imageData}
                  alt="Full payment receipt screenshot"
                  className="w-full max-h-[60vh] object-contain mx-auto"
                />
              </div>

              {gift && (
                <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => handleDeleteReceipt(gift)}
                    className="px-3.5 py-2 text-xs font-medium text-[#B91C1C] bg-[#FEF2F2] hover:bg-[#FEE2E2] border border-[#FECACA] rounded-lg"
                  >
                    Delete Fake Entry
                  </button>
                  {gift.status !== 'verified' && (
                    <button
                      type="button"
                      onClick={async () => {
                        await handleVerifyAndReply(gift, true);
                        setActiveProofGiftId(null);
                      }}
                      className="px-4 py-2 text-xs font-medium text-white bg-[#15803D] hover:bg-[#166534] rounded-lg"
                    >
                      Confirm &amp; Mark Verified
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        );
      })()}
    </div>
  );
}
