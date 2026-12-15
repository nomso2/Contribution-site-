export type MenuCategory =
  | 'Signature'
  | 'Grill & Sides'
  | 'Breakfast & Malt'
  | 'Late Night'
  | 'Drinks';

export type CurrencyCode = 'NGN' | 'USD';

export interface CreatorProfile {
  handle: string;
  displayName: string;
  headline: string;
  bio: string;
  location: string;
  weeklyGoalNgn: number;
  baseMealsCount: number;
  baseRaisedNgn: number;
  bachsPaymentLink: string;
  bachsAccountNumber: string;
  bachsBankName: string;
  bachsAccountName: string;
  preferredCurrency: CurrencyCode;
}

export interface MenuItem {
  id: string;
  title: string;
  category: MenuCategory;
  description: string;
  priceNgn: number;
  priceUsd: number;
  prepNote: string;
  imageUrl: string;
  available: boolean;
  sortOrder: number;
}

export interface MealGift {
  id: string;
  supporterName: string;
  dishSummary: string;
  dishIds: string[];
  amountNgn: number;
  amountUsd: number;
  currency: CurrencyCode;
  paymentMethod: 'bachs_transfer' | 'bachs_link' | 'bachs_checkout';
  paymentReference: string;
  note: string;
  status: 'pledged' | 'verified';
  creatorReply: string;
  cheersCount: number;
  senderUid: string;
  createdAtMs: number;
}

export interface MealReceiptProof {
  giftId: string;
  imageData: string;
  fileName: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  senderUid: string;
  createdAtMs: number;
}

export const HERO_SPREAD_IMAGE =
  '/src/assets/images/hero_nomso_table_1797366825843.jpg';

export const DEFAULT_CREATOR_PROFILE: CreatorProfile = {
  handle: 'nomso',
  displayName: 'Nomso',
  headline: 'Food Table',
  bio: 'Hi Dear😊,\nPick a dish from my real cravings menu below, attach a quick note, and feel free to send to this account.',
  location: 'Lagos, Nigeria',
  weeklyGoalNgn: 100000,
  baseMealsCount: 0,
  baseRaisedNgn: 0,
  bachsPaymentLink: 'https://sandbox-checkout.bachs.io/pay/pl_6981cfe64152',
  bachsAccountNumber: '8107898818',
  bachsBankName: 'OPAY',
  bachsAccountName: 'Chinomso Obunma',
  preferredCurrency: 'NGN',
};

export const DEFAULT_MENU_ITEMS: MenuItem[] = [
  {
    id: 'smoky-party-jollof',
    title: 'Smoky Party Jollof & Plantain',
    category: 'Signature',
    description:
      'Firewood-style Nigerian jollof rice with caramelized sweet dodo, grilled peppered chicken, and fresh lime.',
    priceNgn: 1000,
    priceUsd: 1,
    prepNote: 'From ₦1,000 minimum · Plate of rice',
    imageUrl: '/src/assets/images/dish_jollof_platter_1797366826689.jpg',
    available: true,
    sortOrder: 1,
  },
  {
    id: 'pounded-yam-egusi',
    title: 'Pounded Yam & Egusi Soup',
    category: 'Signature',
    description:
      'Rich melon-seed egusi cooked with pumpkin leaves, tender beef, and stockfish alongside smooth pounded yam.',
    priceNgn: 3500,
    priceUsd: 2.5,
    prepNote: 'Proper Nigerian swallow · Hearty bowl',
    imageUrl: '/src/assets/images/dish_pounded_yam_egusi_1797368122931.jpg',
    available: true,
    sortOrder: 2,
  },
  {
    id: 'yaji-beef-suya',
    title: 'Yaji Beef Suya Skewers',
    category: 'Grill & Sides',
    description:
      'Char-grilled spiced beef suya dusted with roasted groundnut yaji, crisp red onions, and tomatoes.',
    priceNgn: 2500,
    priceUsd: 2,
    prepNote: 'Extra yaji spice · Evening grill',
    imageUrl: '/src/assets/images/dish_suya_skewers_1797366827244.jpg',
    available: true,
    sortOrder: 3,
  },
  {
    id: 'peppered-gizdodo',
    title: 'Peppered Gizdodo & Plantain',
    category: 'Late Night',
    description:
      'Sweet fried plantain cubes tossed with spicy peppered gizzard, red bell peppers, and ata rodo sauce.',
    priceNgn: 3000,
    priceUsd: 2,
    prepNote: 'Late-night favorite · Spicy & sweet',
    imageUrl: '/src/assets/images/dish_peppered_gizdodo_1797368122988.jpg',
    available: true,
    sortOrder: 4,
  },
  {
    id: 'akara-pap-malt',
    title: 'Akara, Pap (Ogi) & Chilled Malt',
    category: 'Breakfast & Malt',
    description:
      'Golden crispy bean cakes served with warm creamy yellow ogi (pap) and an ice-cold Nigerian malt drink.',
    priceNgn: 1500,
    priceUsd: 1,
    prepNote: 'Classic Nigerian breakfast + malt',
    imageUrl: '/src/assets/images/dish_akara_pap_malt_1797368123016.jpg',
    available: true,
    sortOrder: 5,
  },
  {
    id: 'fried-rice-chicken',
    title: 'Fried Rice & Chicken',
    category: 'Signature',
    description:
      'Nigerian-style spiced vegetable fried rice with diced liver, sweet corn, and golden grilled peppered chicken.',
    priceNgn: 5000,
    priceUsd: 3.5,
    prepNote: 'Fresh wok batch · Grilled chicken',
    imageUrl: '/src/assets/images/dish_fried_rice_chicken_1797371771193.jpg',
    available: true,
    sortOrder: 6,
  },
  {
    id: 'spaghetti-chicken',
    title: 'Spaghetti & Chicken',
    category: 'Signature',
    description:
      'Rich Nigerian jollof stir-fried spaghetti with bell peppers and onions topped with crispy seasoned chicken.',
    priceNgn: 4000,
    priceUsd: 2.75,
    prepNote: 'Saucy stir-fry · Crispy chicken',
    imageUrl: '/src/assets/images/dish_spaghetti_chicken_1797371772896.jpg',
    available: true,
    sortOrder: 7,
  },
  {
    id: 'chilled-fanta',
    title: 'Fanta',
    category: 'Drinks',
    description:
      'Ice-cold sparkling orange Fanta to pair with any hot plate of jollof, fried rice, or suya.',
    priceNgn: 500,
    priceUsd: 0.4,
    prepNote: 'Chilled drink · Add-on or pair',
    imageUrl: '/src/assets/images/dish_fanta_chilled_1797372959229.jpg',
    available: true,
    sortOrder: 8,
  },
  {
    id: 'table-water',
    title: 'Table Water',
    category: 'Drinks',
    description:
      'Chilled bottled still table water to keep things refreshed alongside any Nigerian meal.',
    priceNgn: 500,
    priceUsd: 0.4,
    prepNote: 'Chilled bottle · Hydration',
    imageUrl: '/src/assets/images/dish_table_water_1797371774244.jpg',
    available: true,
    sortOrder: 9,
  },
];

export function formatCurrency(
  amountNgn: number,
  amountUsd: number,
  currency: CurrencyCode
): string {
  if (currency === 'USD') {
    return `$${amountUsd.toLocaleString('en-US', {
      minimumFractionDigits: amountUsd % 1 === 0 ? 0 : 2,
      maximumFractionDigits: 2,
    })}`;
  }
  return `₦${Math.round(amountNgn).toLocaleString('en-NG')}`;
}
