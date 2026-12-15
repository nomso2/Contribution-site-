import { useState, useEffect, useMemo } from 'react';
import {
  Plus,
  Minus,
  Heart,
  Copy,
  Check,
  ExternalLink,
  CheckCircle2,
  Menu as MenuIcon,
  X,
  ArrowUpRight,
} from 'lucide-react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  orderBy,
  query,
  limit,
  where,
  updateDoc,
  increment,
  serverTimestamp,
} from 'firebase/firestore';
import {
  ADMIN_EMAIL,
  auth,
  db,
  OperationType,
  handleFirestoreError,
} from './lib/firebase';
import {
  DEFAULT_CREATOR_PROFILE,
  DEFAULT_MENU_ITEMS,
  HERO_SPREAD_IMAGE,
  formatCurrency,
  type CreatorProfile,
  type CurrencyCode,
  type MealGift,
  type MealReceiptProof,
  type MenuCategory,
  type MenuItem,
} from './data/nomsoDefaults';
import { ResilientImage } from './components/ResilientImage';
import {
  TreatCheckoutDrawer,
  type BasketItem,
} from './components/TreatCheckoutDrawer';
import { CreatorStudioDrawer } from './components/CreatorStudioDrawer';

type CategoryFilter = 'All' | MenuCategory;

const CATEGORY_FILTERS: CategoryFilter[] = [
  'All',
  'Signature',
  'Grill & Sides',
  'Breakfast & Malt',
  'Late Night',
  'Drinks',
];

const QUICK_CUSTOM_AMOUNTS_NGN = [1000, 2500, 5000];
const QUICK_CUSTOM_AMOUNTS_USD = [1, 5, 10];
const NGN_PER_USD = 1500;

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<CreatorProfile>(DEFAULT_CREATOR_PROFILE);
  const [menuItems, setMenuItems] = useState<MenuItem[]>(DEFAULT_MENU_ITEMS);
  const [hasFirestoreMenu, setHasFirestoreMenu] = useState(false);
  const [gifts, setGifts] = useState<MealGift[]>([]);
  const [giftsLoading, setGiftsLoading] = useState(true);
  const [proofsByGiftId, setProofsByGiftId] = useState<
    Record<string, MealReceiptProof>
  >({});

  const [currency, setCurrency] = useState<CurrencyCode>('NGN');
  const [activeCategory, setActiveCategory] = useState<CategoryFilter>('All');
  const [basketMap, setBasketMap] = useState<Record<string, number>>({});
  const [customAmountNgn, setCustomAmountNgn] = useState<number>(0);
  const [customInput, setCustomInput] = useState<string>('1000');
  const [customError, setCustomError] = useState<string | null>(null);

  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [studioOpen, setStudioOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [copiedAccount, setCopiedAccount] = useState(false);
  const [cheeredIds, setCheeredIds] = useState<Record<string, boolean>>({});

  const isNomsoAdmin =
    Boolean(user?.emailVerified) && user?.email === ADMIN_EMAIL;

  // Private Creator Studio access via ?studio=1 or #studio / #creator
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (
      params.get('studio') === '1' ||
      window.location.hash === '#studio' ||
      window.location.hash === '#creator'
    ) {
      setStudioOpen(true);
    }
  }, []);

  // Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
    });
    return unsub;
  }, []);

  // Subscribe to creator profile (/creators/nomso)
  useEffect(() => {
    const profileRef = doc(db, 'creators', 'nomso');
    const unsub = onSnapshot(
      profileRef,
      (snap) => {
        if (snap.exists()) {
          const d = snap.data();
          const nextProfile: CreatorProfile = {
            handle: String(d.handle || 'nomso'),
            displayName: String(d.displayName || 'Nomso'),
            headline: String(d.headline || DEFAULT_CREATOR_PROFILE.headline),
            bio: String(
              !d.bio ||
                d.bio ===
                  'Pick a dish from my real cravings menu below, attach a quick note, and feel free to send to this account.'
                ? DEFAULT_CREATOR_PROFILE.bio
                : d.bio
            ),
            location: String(d.location || 'Lagos, Nigeria'),
            weeklyGoalNgn: Number(d.weeklyGoalNgn || 100000),
            baseMealsCount: 0,
            baseRaisedNgn: 0,
            bachsPaymentLink: String(
              d.bachsPaymentLink || DEFAULT_CREATOR_PROFILE.bachsPaymentLink
            ),
            bachsAccountNumber: String(
              d.bachsAccountNumber || DEFAULT_CREATOR_PROFILE.bachsAccountNumber
            ),
            bachsBankName: String(
              !d.bachsBankName || d.bachsBankName === 'Bachs NGN Virtual Account'
                ? DEFAULT_CREATOR_PROFILE.bachsBankName
                : d.bachsBankName
            ),
            bachsAccountName: String(
              !d.bachsAccountName || d.bachsAccountName === 'Nomso Obunma'
                ? DEFAULT_CREATOR_PROFILE.bachsAccountName
                : d.bachsAccountName
            ),
            preferredCurrency: d.preferredCurrency === 'USD' ? 'USD' : 'NGN',
          };
          setProfile(nextProfile);
        }
      },
      (error) => {
        // Fallback silently to defaults only if uninitialized; log structured error
        console.warn('Creator profile listener note:', error.message);
      }
    );
    return unsub;
  }, []);

  // Load menu items once & listen for creator updates
  useEffect(() => {
    const menuQuery = query(
      collection(db, 'menuItems'),
      orderBy('sortOrder', 'asc'),
      limit(50)
    );
    const unsub = onSnapshot(
      menuQuery,
      (snap) => {
        if (snap.empty) {
          setHasFirestoreMenu(false);
          setMenuItems(DEFAULT_MENU_ITEMS);
        } else {
          setHasFirestoreMenu(true);
          const loaded: MenuItem[] = snap.docs.map((docSnap) => {
            const d = docSnap.data();
            return {
              id: docSnap.id,
              title: String(d.title || 'Dish'),
              category: (d.category as MenuCategory) || 'Signature',
              description: String(d.description || ''),
              priceNgn: Number(d.priceNgn || 1000),
              priceUsd: Number(d.priceUsd || 1),
              prepNote: String(d.prepNote || ''),
              imageUrl:
                docSnap.id === 'chilled-fanta'
                  ? '/src/assets/images/dish_fanta_chilled_1797372959229.jpg'
                  : String(d.imageUrl || ''),
              available: Boolean(d.available),
              sortOrder: Number(d.sortOrder || 0),
            };
          });
          const loadedIds = new Set(loaded.map((item) => item.id));
          const missingDefaults = DEFAULT_MENU_ITEMS.filter(
            (item) => !loadedIds.has(item.id)
          );
          const merged = [...loaded, ...missingDefaults].sort(
            (a, b) => a.sortOrder - b.sortOrder
          );
          setMenuItems(merged);
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'menuItems');
      }
    );
    return unsub;
  }, []);

  // Live Supporter Wall listener (public only reads verified gifts; admin reads all for Receipts)
  useEffect(() => {
    const giftsQuery = isNomsoAdmin
      ? query(
          collection(db, 'mealGifts'),
          orderBy('createdAt', 'desc'),
          limit(30)
        )
      : query(
          collection(db, 'mealGifts'),
          where('status', '==', 'verified'),
          limit(30)
        );
    const unsub = onSnapshot(
      giftsQuery,
      (snap) => {
        const loaded: MealGift[] = snap.docs.map((docSnap) => {
          const d = docSnap.data();
          const ts = d.createdAt?.toMillis ? d.createdAt.toMillis() : Date.now();
          return {
            id: docSnap.id,
            supporterName: String(d.supporterName || 'Friend'),
            dishSummary: String(d.dishSummary || 'Meal Treat'),
            dishIds: Array.isArray(d.dishIds) ? d.dishIds.map(String) : [],
            amountNgn: Number(d.amountNgn || 0),
            amountUsd: Number(d.amountUsd || 0),
            currency: d.currency === 'USD' ? 'USD' : 'NGN',
            paymentMethod:
              d.paymentMethod === 'bachs_link' ||
              d.paymentMethod === 'bachs_checkout'
                ? d.paymentMethod
                : 'bachs_transfer',
            paymentReference: String(d.paymentReference || 'NOMSO'),
            note: String(d.note || ''),
            status: d.status === 'verified' ? 'verified' : 'pledged',
            creatorReply: String(d.creatorReply || ''),
            cheersCount: Number(d.cheersCount || 0),
            senderUid: String(d.senderUid || 'guest'),
            createdAtMs: ts,
          };
        });
        loaded.sort((a, b) => b.createdAtMs - a.createdAtMs);
        setGifts(loaded);
        setGiftsLoading(false);
      },
      (error) => {
        setGiftsLoading(false);
        handleFirestoreError(error, OperationType.LIST, 'mealGifts');
      }
    );
    return unsub;
  }, [isNomsoAdmin]);

  // Private payment screenshot proofs listener (admin-only)
  useEffect(() => {
    if (!isNomsoAdmin) {
      setProofsByGiftId({});
      return;
    }
    const proofsQuery = query(
      collection(db, 'mealReceiptProofs'),
      orderBy('createdAt', 'desc'),
      limit(30)
    );
    const unsub = onSnapshot(
      proofsQuery,
      (snap) => {
        const next: Record<string, MealReceiptProof> = {};
        for (const docSnap of snap.docs) {
          const d = docSnap.data();
          const ts = d.createdAt?.toMillis ? d.createdAt.toMillis() : Date.now();
          const mime =
            d.mimeType === 'image/png' || d.mimeType === 'image/webp'
              ? d.mimeType
              : 'image/jpeg';
          next[docSnap.id] = {
            giftId: String(d.giftId || docSnap.id),
            imageData: String(d.imageData || ''),
            fileName: String(d.fileName || 'receipt.jpg'),
            mimeType: mime,
            senderUid: String(d.senderUid || 'guest'),
            createdAtMs: ts,
          };
        }
        setProofsByGiftId(next);
      },
      (error) => {
        handleFirestoreError(
          error,
          OperationType.LIST,
          'mealReceiptProofs'
        );
      }
    );
    return unsub;
  }, [isNomsoAdmin]);

  // Optional check for URL return from Bachs hosted checkout
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const ref = params.get('treat_ref');
    if (ref) {
      getDoc(doc(db, 'creators', 'nomso')).catch(() => {});
    }
  }, []);

  const visibleMenu = useMemo(() => {
    const availableOnly = menuItems.filter((item) => item.available);
    if (activeCategory === 'All') return availableOnly;
    return availableOnly.filter((item) => item.category === activeCategory);
  }, [menuItems, activeCategory]);

  const basket: BasketItem[] = useMemo(() => {
    return Object.entries(basketMap)
      .filter(([, qty]) => qty > 0)
      .map(([id, quantity]) => {
        const item = menuItems.find((m) => m.id === id);
        return item ? { item, quantity } : null;
      })
      .filter((entry): entry is BasketItem => entry !== null);
  }, [basketMap, menuItems]);

  const totalBasketCount = useMemo(() => {
    const itemSum = basket.reduce((sum, entry) => sum + entry.quantity, 0);
    return itemSum + (customAmountNgn > 0 ? 1 : 0);
  }, [basket, customAmountNgn]);

  const verifiedGifts = useMemo(
    () => gifts.filter((g) => g.status === 'verified'),
    [gifts]
  );
  const liveRaisedNgn = useMemo(
    () => verifiedGifts.reduce((sum, g) => sum + g.amountNgn, 0),
    [verifiedGifts]
  );
  const liveMealsCount = verifiedGifts.length;
  const mostGiftedDish = useMemo(() => {
    if (verifiedGifts.length === 0) {
      return {
        title: 'None yet',
        subtitle: 'Waiting for the first plate',
      };
    }
    const counts: Record<string, number> = {};
    for (const g of verifiedGifts) {
      for (const id of g.dishIds) {
        counts[id] = (counts[id] || 0) + 1;
      }
    }
    const sorted = Object.entries(counts).sort((a, b) => b[1] - a[1]);
    const topId = sorted[0]?.[0];
    if (!topId) {
      return {
        title: 'None yet',
        subtitle: 'Waiting for the first plate',
      };
    }
    const matchedMenu = menuItems.find((m) => m.id === topId);
    const title =
      matchedMenu?.title ||
      (topId === 'custom_treat'
        ? 'Custom Meal Treat'
        : verifiedGifts[0].dishSummary);
    return {
      title,
      subtitle: `${sorted[0][1]} ${sorted[0][1] === 1 ? 'order' : 'orders'} recorded live`,
    };
  }, [verifiedGifts, menuItems]);

  const hasBachsConfigured = Boolean(
    profile.bachsAccountNumber.trim() || profile.bachsPaymentLink.trim()
  );

  const handleUpdateQty = (itemId: string, delta: number) => {
    setBasketMap((prev) => {
      const nextQty = Math.max(0, (prev[itemId] || 0) + delta);
      if (nextQty === 0) {
        const copy = { ...prev };
        delete copy[itemId];
        return copy;
      }
      return { ...prev, [itemId]: nextQty };
    });
  };

  const handleQuickSendDish = (item: MenuItem) => {
    setBasketMap((prev) => ({
      ...prev,
      [item.id]: Math.max(1, prev[item.id] || 0),
    }));
    setCheckoutOpen(true);
  };

  const handleQuickSendAmount = (amountNgn: number) => {
    setCustomAmountNgn(amountNgn);
    setCheckoutOpen(true);
  };

  const handleCheer = async (gift: MealGift) => {
    if (cheeredIds[gift.id]) return;
    setCheeredIds((prev) => ({ ...prev, [gift.id]: true }));
    // Only persist to Firestore if this is a real Firestore document (not starter example)
    if (gifts.some((g) => g.id === gift.id)) {
      try {
        await updateDoc(doc(db, 'mealGifts', gift.id), {
          cheersCount: increment(1),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `mealGifts/${gift.id}`);
      }
    }
  };

  const handleCopyAccount = async () => {
    if (!profile.bachsAccountNumber) return;
    try {
      await navigator.clipboard.writeText(profile.bachsAccountNumber);
      setCopiedAccount(true);
      setTimeout(() => setCopiedAccount(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const scrollTo = (id: string) => {
    setMobileMenuOpen(false);
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#FAFAFA] text-[#18181B]">
      {/* Strict 3-Zone Top Bar */}
      <header className="sticky top-0 z-40 bg-[#FAFAFA]/95 backdrop-blur-sm border-b border-[#E4E4E7]">
        <div className="max-w-[1200px] mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="font-display text-lg font-semibold tracking-tight text-[#18181B] whitespace-nowrap shrink-0"
          >
            Food Table
          </a>

          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-8 text-sm font-medium text-[#52525B]"
          >
            <a
              href="#menu"
              className="hover:text-[#18181B] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Menu
            </a>
            <a
              href="#supporters"
              className="hover:text-[#18181B] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Supporter Wall
            </a>
            <a
              href="#bachs"
              className="hover:text-[#18181B] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Bachs Direct
            </a>
            {isNomsoAdmin && (
              <button
                type="button"
                onClick={() => setStudioOpen(true)}
                className="hover:text-[#18181B] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
              >
                Creator Studio
              </button>
            )}
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setCheckoutOpen(true)}
              className="hidden sm:inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#18181B] hover:bg-[#27272A] rounded-lg transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
            >
              <span>
                {totalBasketCount > 0
                  ? `Treat Basket (${totalBasketCount})`
                  : 'Send a Meal'}
              </span>
            </button>
            <button
              type="button"
              aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="md:hidden inline-flex items-center justify-center w-10 h-10 rounded-lg border border-[#E4E4E7] bg-white text-[#18181B]"
            >
              {mobileMenuOpen ? (
                <X className="w-5 h-5" />
              ) : (
                <MenuIcon className="w-5 h-5" />
              )}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <div className="md:hidden border-t border-[#E4E4E7] bg-white px-6 py-4 space-y-2">
            <a
              href="#menu"
              onClick={() => setMobileMenuOpen(false)}
              className="block py-2 text-sm font-medium text-[#18181B]"
            >
              Menu
            </a>
            <a
              href="#supporters"
              onClick={() => setMobileMenuOpen(false)}
              className="block py-2 text-sm font-medium text-[#18181B]"
            >
              Supporter Wall
            </a>
            <a
              href="#bachs"
              onClick={() => setMobileMenuOpen(false)}
              className="block py-2 text-sm font-medium text-[#18181B]"
            >
              Bachs Direct
            </a>
            {isNomsoAdmin && (
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setStudioOpen(true);
                }}
                className="block w-full text-left py-2 text-sm font-medium text-[#18181B]"
              >
                Creator Studio
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                setCheckoutOpen(true);
              }}
              className="w-full mt-2 px-4 py-2.5 text-sm font-medium text-white bg-[#D97706] rounded-lg"
            >
              {totalBasketCount > 0
                ? `Treat Basket (${totalBasketCount})`
                : 'Send a Meal'}
            </button>
          </div>
        )}
      </header>

      <main id="top" className="flex-1">
        {/* Hero Split */}
        <section className="max-w-[1200px] mx-auto px-6 pt-10 pb-10 md:pt-14 md:pb-12">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-stretch">
            <div className="lg:col-span-5 flex flex-col justify-between py-1">
              <div className="space-y-5">
                <h1 className="font-display text-[clamp(1.75rem,3vw,2.45rem)] font-medium leading-[1.3] tracking-tight text-[#18181B] whitespace-pre-line">
                  {profile.bio}
                </h1>
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-8">
                <button
                  type="button"
                  onClick={() => scrollTo('menu')}
                  className="inline-flex items-center gap-2 px-6 py-3 text-sm font-medium text-white bg-[#D97706] hover:bg-[#B45309] rounded-lg transition-colors whitespace-nowrap shrink-0 min-h-[44px]"
                >
                  <span>Browse Cravings Menu</span>
                  <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => handleQuickSendAmount(1000)}
                  className="inline-flex items-center px-5 py-3 text-sm font-medium text-[#18181B] bg-white border border-[#E4E4E7] hover:bg-[#F4F4F5] rounded-lg transition-colors whitespace-nowrap shrink-0 min-h-[44px]"
                >
                  Quick Treat ₦1,000
                </button>
              </div>
            </div>

            <div className="lg:col-span-7">
              <div className="relative h-full min-h-[300px] lg:min-h-[430px] rounded-xl overflow-hidden border border-[#E4E4E7] bg-[#F4F4F5]">
                <ResilientImage
                  src={HERO_SPREAD_IMAGE}
                  alt="Food Table spread with jollof rice, fried plantains, suya skewers, and chilled craft malt"
                  title="Food Table"
                  className="w-full h-full lg:h-full object-cover"
                />
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/35 to-transparent p-6">
                  <p className="text-sm font-medium text-white">
                    Nigerian Favorites — Jollof Rice, Suya, Egusi &amp; Chilled Malt
                  </p>
                  <p className="text-xs text-white/85 mt-1">
                    Pick any dish below from ₦1,000 minimum
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Full-Width 3-Column Live Table Strip */}
          <div className="mt-10 pt-8 border-t border-[#E4E4E7] grid grid-cols-1 sm:grid-cols-3 gap-8">
            <div className="space-y-1">
              <p className="font-display text-2xl font-semibold text-[#18181B] tabular-nums">
                {liveMealsCount} Meals
              </p>
              <p className="text-sm font-medium text-[#18181B]">
                Sent by Friends
              </p>
              <p className="text-xs text-[#71717A] font-mono tabular-nums">
                {formatCurrency(
                  liveRaisedNgn,
                  Math.round(liveRaisedNgn / 1500),
                  currency
                )}{' '}
                total received live
              </p>
            </div>

            <div className="space-y-1">
              <p className="font-display text-2xl font-semibold text-[#18181B]">
                {hasBachsConfigured ? 'Connected' : 'Not linked yet'}
              </p>
              <p className="text-sm font-medium text-[#18181B]">
                Direct Payout
              </p>
              <p className="text-xs text-[#71717A]">
                {profile.bachsAccountNumber
                  ? `${profile.bachsBankName || 'OPAY'} · ${profile.bachsAccountNumber}`
                  : profile.bachsPaymentLink
                    ? 'Food Table payment link active'
                    : 'Direct transfer ready'}
              </p>
            </div>

            <div className="space-y-1">
              <p className="font-display text-2xl font-semibold text-[#18181B] truncate">
                {mostGiftedDish.title}
              </p>
              <p className="text-sm font-medium text-[#18181B]">
                Most Gifted Dish
              </p>
              <p className="text-xs text-[#71717A]">
                {mostGiftedDish.subtitle}
              </p>
            </div>
          </div>
        </section>

        {/* Curated Cravings Menu */}
        <section
          id="menu"
          className="border-t border-[#E4E4E7] bg-white py-14 md:py-16"
        >
          <div className="max-w-[1200px] mx-auto px-6 space-y-8">
            <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
              <div className="space-y-2 max-w-xl">
                <p className="text-xs text-[#71717A]">Nomso’s Cravings Menu</p>
                <h2 className="font-display text-3xl md:text-4xl font-semibold tracking-tight text-[#18181B]">
                  Pick a dish or build a meal combo
                </h2>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                {/* Category Filter Tabs */}
                <div
                  role="group"
                  aria-label="Filter dishes by category"
                  className="inline-flex flex-wrap items-center gap-1 p-1 bg-[#F4F4F5] rounded-lg"
                >
                  {CATEGORY_FILTERS.map((cat) => {
                    const active = activeCategory === cat;
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setActiveCategory(cat)}
                        aria-pressed={active}
                        className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 min-h-[34px] ${
                          active
                            ? 'bg-white text-[#18181B] shadow-sm'
                            : 'text-[#52525B] hover:text-[#18181B]'
                        }`}
                      >
                        {cat}
                      </button>
                    );
                  })}
                </div>

                {/* Currency Switcher (NGN / USD) */}
                <div
                  role="group"
                  aria-label="Display currency"
                  className="inline-flex items-center gap-1 p-1 bg-[#F4F4F5] rounded-lg"
                >
                  {(['NGN', 'USD'] as CurrencyCode[]).map((code) => (
                    <button
                      key={code}
                      type="button"
                      onClick={() => {
                        setCurrency(code);
                        setCustomError(null);
                        setCustomInput(code === 'USD' ? '5' : '1000');
                      }}
                      aria-pressed={currency === code}
                      className={`px-3 py-1.5 font-mono text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 min-h-[34px] ${
                        currency === code
                          ? 'bg-white text-[#18181B] shadow-sm'
                          : 'text-[#52525B] hover:text-[#18181B]'
                      }`}
                    >
                      {code === 'NGN' ? 'NGN ₦' : 'USD $'}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Send a Generous Meal 😊 Strip (Naira or Dollar) */}
            <div className="bg-[#FAFAFA] border border-[#E4E4E7] rounded-xl p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
              <div className="space-y-1">
                <h3 className="font-display text-lg font-semibold text-[#18181B]">
                  Send a Generous Meal 😊
                </h3>
                <p className="text-sm text-[#52525B]">
                  Enter any amount in Naira (min ₦1,000) or Dollar (min $1) with
                  no maximum limit.
                </p>
                {customError && (
                  <p className="text-xs text-[#B91C1C] font-medium pt-1">
                    {customError}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2.5 w-full lg:w-auto">
                {(currency === 'USD'
                  ? QUICK_CUSTOM_AMOUNTS_USD
                  : QUICK_CUSTOM_AMOUNTS_NGN
                ).map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => {
                      setCustomError(null);
                      setCustomInput(String(amt));
                      handleQuickSendAmount(
                        currency === 'USD'
                          ? Math.round(amt * NGN_PER_USD)
                          : amt
                      );
                    }}
                    className="px-3.5 sm:px-4 py-2.5 font-mono text-xs font-medium bg-white border border-[#E4E4E7] hover:border-[#D97706] rounded-lg tabular-nums min-h-[42px]"
                  >
                    {currency === 'USD'
                      ? `$${amt}`
                      : `₦${amt.toLocaleString('en-NG')}`}
                  </button>
                ))}

                <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                  <div className="inline-flex items-center p-1 bg-white border border-[#E4E4E7] rounded-lg min-h-[42px]">
                    {(['NGN', 'USD'] as CurrencyCode[]).map((code) => (
                      <button
                        key={code}
                        type="button"
                        onClick={() => {
                          setCurrency(code);
                          setCustomError(null);
                          setCustomInput(code === 'USD' ? '5' : '1000');
                        }}
                        className={`px-2.5 py-1 font-mono text-xs font-medium rounded-md transition-colors ${
                          currency === code
                            ? 'bg-[#18181B] text-white'
                            : 'text-[#52525B] hover:text-[#18181B]'
                        }`}
                      >
                        {code === 'NGN' ? '₦' : '$'}
                      </button>
                    ))}
                  </div>
                  <input
                    type="number"
                    min={currency === 'USD' ? 1 : 1000}
                    step={currency === 'USD' ? 'any' : 100}
                    aria-label={
                      currency === 'USD'
                        ? 'Custom meal amount in USD (minimum 1, no maximum)'
                        : 'Custom meal amount in Naira (minimum 1,000, no maximum)'
                    }
                    value={customInput}
                    onChange={(e) => {
                      setCustomInput(e.target.value);
                      if (customError) setCustomError(null);
                    }}
                    className="flex-1 min-w-[90px] sm:flex-none sm:w-32 min-h-[42px] px-3 font-mono text-sm bg-white border border-[#D4D4D8] rounded-lg focus:outline-none focus:border-[#D97706]"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const val = Number(customInput);
                      if (currency === 'USD') {
                        if (!Number.isFinite(val) || val < 1) {
                          setCustomError('Minimum dollar amount is $1.');
                          return;
                        }
                        setCustomError(null);
                        handleQuickSendAmount(Math.round(val * NGN_PER_USD));
                        return;
                      }
                      if (!Number.isFinite(val) || val < 1000) {
                        setCustomError('Minimum meal amount is ₦1,000.');
                        return;
                      }
                      setCustomError(null);
                      handleQuickSendAmount(Math.round(val));
                    }}
                    className="px-4 py-2.5 text-sm font-medium text-white bg-[#D97706] hover:bg-[#B45309] rounded-lg whitespace-nowrap shrink-0 min-h-[42px]"
                  >
                    Send a Generous Meal 😊
                  </button>
                </div>
              </div>
            </div>

            {/* 3-Column Uniform Culinary Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {visibleMenu.map((item) => {
                const qty = basketMap[item.id] || 0;
                return (
                  <article
                    key={item.id}
                    className="group bg-[#FAFAFA] border border-[#E4E4E7] rounded-xl overflow-hidden flex flex-col transition-all duration-150 hover:-translate-y-0.5 hover:border-[#D4D4D8]"
                  >
                    <div className="aspect-[4/3] w-full bg-[#F4F4F5] overflow-hidden">
                      <ResilientImage
                        src={item.imageUrl}
                        alt={item.title}
                        title={item.title}
                        className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                      />
                    </div>

                    <div className="p-6 flex-1 flex flex-col justify-between gap-5">
                      <div className="space-y-2">
                        <div className="flex items-center gap-2 text-xs text-[#71717A]">
                          <span>{item.category}</span>
                          {item.prepNote && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="truncate">{item.prepNote}</span>
                            </>
                          )}
                        </div>

                        <div className="flex items-baseline justify-between gap-3">
                          <h3 className="font-display text-lg font-semibold text-[#18181B]">
                            {item.title}
                          </h3>
                          <span className="font-mono text-base font-medium text-[#18181B] tabular-nums shrink-0">
                            {formatCurrency(
                              item.priceNgn,
                              item.priceUsd,
                              currency
                            )}
                          </span>
                        </div>

                        <p className="text-sm text-[#52525B] leading-relaxed">
                          {item.description}
                        </p>
                      </div>

                      <div className="pt-4 border-t border-[#E4E4E7] flex items-center justify-between gap-3">
                        {qty > 0 ? (
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleUpdateQty(item.id, -1)}
                              aria-label={`Remove one ${item.title}`}
                              className="w-9 h-9 rounded-lg border border-[#E4E4E7] bg-white flex items-center justify-center hover:bg-[#F4F4F5]"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <span className="font-mono text-sm font-medium w-6 text-center tabular-nums">
                              {qty}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleUpdateQty(item.id, 1)}
                              aria-label={`Add one ${item.title}`}
                              className="w-9 h-9 rounded-lg border border-[#E4E4E7] bg-white flex items-center justify-center hover:bg-[#F4F4F5]"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleUpdateQty(item.id, 1)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#18181B] bg-white border border-[#E4E4E7] hover:bg-[#F4F4F5] rounded-lg min-h-[38px] whitespace-nowrap shrink-0"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>Add to Basket</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => handleQuickSendDish(item)}
                          className="px-4 py-2 text-xs font-medium text-white bg-[#18181B] hover:bg-[#D97706] rounded-lg transition-colors min-h-[38px] whitespace-nowrap shrink-0"
                        >
                          Send Now
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        {/* Live Supporter Meal Wall */}
        <section
          id="supporters"
          className="border-t border-[#E4E4E7] bg-[#FAFAFA] py-14 md:py-16"
        >
          <div className="max-w-[1200px] mx-auto px-6 space-y-8">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div className="space-y-1.5">
                <p className="text-xs text-[#71717A]">
                  Live Table Ledger · Real-Time Updates
                </p>
                <h2 className="font-display text-3xl font-semibold tracking-tight text-[#18181B]">
                  Friends who bought Nomso food
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setCheckoutOpen(true)}
                className="self-start sm:self-auto px-4 py-2.5 text-xs font-medium text-[#18181B] bg-white border border-[#E4E4E7] hover:bg-[#F4F4F5] rounded-lg whitespace-nowrap shrink-0 min-h-[40px]"
              >
                Add Your Meal Note
              </button>
            </div>

            {giftsLoading ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                {[1, 2].map((skeleton) => (
                  <div
                    key={skeleton}
                    className="h-36 bg-white border border-[#E4E4E7] rounded-xl animate-pulse"
                  />
                ))}
              </div>
            ) : verifiedGifts.length === 0 ? (
              <div className="bg-white border border-[#E4E4E7] rounded-xl p-10 text-center space-y-3">
                <p className="font-display text-xl font-semibold text-[#18181B]">
                  No verified meals yet
                </p>
                <p className="text-sm text-[#52525B] max-w-md mx-auto">
                  Every verified meal sent via OPAY or Bachs appears here live
                  with your name, dish choice, and note.
                </p>
                <button
                  type="button"
                  onClick={() => scrollTo('menu')}
                  className="mt-2 px-5 py-2.5 text-sm font-medium text-white bg-[#D97706] hover:bg-[#B45309] rounded-lg"
                >
                  Send the First Plate
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                {verifiedGifts.map((gift) => (
                  <article
                    key={gift.id}
                    className="bg-white border border-[#E4E4E7] rounded-xl p-6 flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-4">
                        <div>
                          <p className="font-display text-lg font-semibold text-[#18181B]">
                            {gift.supporterName}
                          </p>
                          <p className="text-xs text-[#52525B] mt-0.5">
                            {gift.dishSummary}
                          </p>
                        </div>

                        <div className="text-right shrink-0">
                          <p className="font-mono text-sm font-medium text-[#18181B] tabular-nums">
                            {formatCurrency(
                              gift.amountNgn,
                              gift.amountUsd,
                              currency
                            )}
                          </p>
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium mt-0.5 text-[#15803D]">
                            <CheckCircle2 className="w-3 h-3" />
                            <span>Verified Receipt</span>
                          </span>
                        </div>
                      </div>

                      {gift.note && (
                        <p className="text-sm text-[#3F3F46] leading-relaxed">
                          “{gift.note}”
                        </p>
                      )}

                      {gift.creatorReply && (
                        <div className="bg-[#FAFAFA] border border-[#E4E4E7] rounded-lg px-3.5 py-2.5 text-xs text-[#52525B]">
                          <span className="font-medium text-[#18181B]">
                            {profile.displayName} replied:{' '}
                          </span>
                          {gift.creatorReply}
                        </div>
                      )}
                    </div>

                    <div className="pt-3 border-t border-[#F4F4F5] flex items-center justify-between text-xs text-[#71717A]">
                      <span className="font-mono tabular-nums">
                        Ref {gift.paymentReference} ·{' '}
                        {new Date(gift.createdAtMs).toLocaleDateString('en-US', {
                          month: 'short',
                          day: 'numeric',
                        })}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCheer(gift)}
                        disabled={Boolean(cheeredIds[gift.id])}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border transition-colors ${
                          cheeredIds[gift.id]
                            ? 'bg-[#FFFBEB] border-[#FDE68A] text-[#B45309]'
                            : 'bg-white border-[#E4E4E7] text-[#52525B] hover:text-[#18181B]'
                        }`}
                      >
                        <Heart className="w-3.5 h-3.5" />
                        <span className="font-mono tabular-nums">
                          {gift.cheersCount}
                        </span>
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Direct Bachs Account Integration Section */}
        <section
          id="bachs"
          className="border-t border-[#E4E4E7] bg-white py-14 md:py-16"
        >
          <div className="max-w-[1200px] mx-auto px-6 grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
            <div className="lg:col-span-6 space-y-4">
              <p className="text-xs text-[#71717A]">
                Direct Funds Settlement · Powered by Bachs
              </p>
              <h2 className="font-display text-3xl font-semibold tracking-tight text-[#18181B]">
                Every treat settles straight into Nomso’s Bachs account
              </h2>
              <p className="text-[15px] text-[#52525B] leading-[1.65]">
                Unlike third-party tipping platforms that hold creator balances
                for days, supporters pay directly via Nomso’s OPAY bank account
                or Bachs payment link—supporting local bank transfers, cards,
                and USD.
              </p>
              {isNomsoAdmin && (
                <div className="pt-2 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setStudioOpen(true)}
                    className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-[#18181B] bg-[#F4F4F5] hover:bg-[#E4E4E7] rounded-lg transition-colors min-h-[42px]"
                  >
                    <span>Update Payout Details</span>
                  </button>
                </div>
              )}
            </div>

            <div className="lg:col-span-6 bg-[#FAFAFA] border border-[#E4E4E7] rounded-xl p-6 md:p-8 space-y-5">
              <div className="flex items-center justify-between gap-4 pb-4 border-b border-[#E4E4E7]">
                <div>
                  <p className="text-xs text-[#71717A]">Receiving Destination</p>
                  <p className="font-display text-xl font-semibold text-[#18181B] mt-0.5">
                    {profile.bachsAccountName || profile.displayName}
                  </p>
                </div>
                <span className="text-xs font-medium text-[#15803D]">
                  {hasBachsConfigured ? 'Ready to Receive' : 'Setup Needed'}
                </span>
              </div>

              {profile.bachsPaymentLink && (
                <div className="flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-xs text-[#71717A]">
                      Bachs Food Table Payment Link
                    </p>
                    <p className="text-xs font-mono text-[#18181B] truncate mt-0.5">
                      {profile.bachsPaymentLink}
                    </p>
                  </div>
                  <a
                    href={profile.bachsPaymentLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#D97706] hover:bg-[#B45309] rounded-lg whitespace-nowrap shrink-0 min-h-[40px]"
                  >
                    <span>Pay via Bachs Link</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              )}

              {profile.bachsAccountNumber ? (
                <div className="pt-4 border-t border-[#E4E4E7] flex items-center justify-between gap-4">
                  <div>
                    <p className="text-xs text-[#71717A]">
                      {profile.bachsBankName || 'OPAY'}
                    </p>
                    <p className="font-mono text-2xl font-medium text-[#18181B] tabular-nums mt-0.5">
                      {profile.bachsAccountNumber}
                    </p>
                    <p className="text-xs text-[#52525B] mt-0.5">
                      {profile.bachsAccountName || profile.displayName}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleCopyAccount}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-white border border-[#E4E4E7] hover:bg-[#F4F4F5] rounded-lg min-h-[40px] shrink-0"
                  >
                    {copiedAccount ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-[#15803D]" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy Account</span>
                      </>
                    )}
                  </button>
                </div>
              ) : isNomsoAdmin ? (
                <p className="pt-4 border-t border-[#E4E4E7] text-xs text-[#71717A] leading-relaxed">
                  Open{' '}
                  <button
                    type="button"
                    onClick={() => setStudioOpen(true)}
                    className="font-medium text-[#18181B] underline underline-offset-2"
                  >
                    Creator Studio
                  </button>{' '}
                  to display a bank account number or update your checkout URL.
                </p>
              ) : null}
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-[#E4E4E7] bg-[#FAFAFA]">
        <div className="max-w-[1200px] mx-auto px-6 py-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-[#71717A]">
          <div className="flex items-center gap-2.5">
            <span className="font-display text-sm font-semibold text-[#18181B]">
              Food Table
            </span>
            <span aria-hidden="true">·</span>
            <span>@{profile.handle}</span>
          </div>

          <div className="flex flex-wrap items-center gap-6">
            <a href="#menu" className="hover:text-[#18181B]">
              Menu
            </a>
            <a href="#supporters" className="hover:text-[#18181B]">
              Supporter Wall
            </a>
            <a href="#bachs" className="hover:text-[#18181B]">
              Bachs Direct
            </a>
            {isNomsoAdmin && (
              <button
                type="button"
                onClick={() => setStudioOpen(true)}
                className="hover:text-[#18181B]"
              >
                Creator Studio
              </button>
            )}
            <span>Direct settlement via Bachs</span>
          </div>
        </div>
      </footer>

      {/* Treat Checkout Drawer */}
      <TreatCheckoutDrawer
        open={checkoutOpen}
        onClose={() => setCheckoutOpen(false)}
        basket={basket}
        customAmountNgn={customAmountNgn}
        currency={currency}
        profile={profile}
        onCurrencyChange={(nextCurrency) => setCurrency(nextCurrency)}
        onUpdateQty={handleUpdateQty}
        onSetCustomAmount={(amt) => setCustomAmountNgn(amt)}
        onClearCustomAmount={() => setCustomAmountNgn(0)}
        onSuccessComplete={() => {
          setBasketMap({});
          setCustomAmountNgn(0);
        }}
      />

      {/* Creator Studio & Bachs Setup Drawer */}
      <CreatorStudioDrawer
        open={studioOpen}
        onClose={() => setStudioOpen(false)}
        user={user}
        profile={profile}
        menuItems={menuItems}
        gifts={gifts}
        proofsByGiftId={proofsByGiftId}
        hasFirestoreMenu={hasFirestoreMenu}
      />
    </div>
  );
}
