import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { Product } from '@/types/eyewear';

export interface SelectedVisitFrame {
  product: Product;
  source: 'DIRECT_PRODUCT_PAGE' | 'VIRTUAL_TRY_ON';
}

interface StorefrontContextValue {
  selectedFrames: SelectedVisitFrame[];
  addVisitFrame: (product: Product, source?: 'DIRECT_PRODUCT_PAGE' | 'VIRTUAL_TRY_ON') => void;
  removeVisitFrame: (productId: string) => void;
  isFrameSelectedForVisit: (productId: string) => boolean;
  wishlistIds: string[];
  toggleWishlist: (productId: string) => void;
  compareIds: string[];
  toggleCompare: (productId: string) => void;
  clearCompare: () => void;
  isTrayOpen: boolean;
  setIsTrayOpen: (open: boolean) => void;
  orderIntentProduct: Product | null;
  setOrderIntentProduct: (product: Product | null) => void;
  activateUser: (uid: string | null) => void;
  clearPrivateState: () => void;
}

const StorefrontContext = createContext<StorefrontContextValue | undefined>(undefined);

const STORAGE_KEYS = {
  visitFrames: 'emo_draft_visit_frames',
  wishlist: 'emo_draft_wishlist_ids',
  compare: 'emo_draft_compare_ids',
  orderIntentProduct: 'emo_draft_order_intent_product',
  owner: 'emo_draft_state_owner',
};

function readStorage<T>(key: string, fallback: T): T {
  try {
    const raw = sessionStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeStorage<T>(key: string, value: T): void {
  try {
    sessionStorage.setItem(key, JSON.stringify(value));
  } catch (error) {
    console.error(`Could not persist storefront state (${key})`, error);
  }
}

export function StorefrontProvider({ children }: { children: React.ReactNode }) {
  const ownerRef = useRef<string | null>(readStorage<string | null>(STORAGE_KEYS.owner, null));
  const stateOwnerReady = useRef(false);
  const [selectedFrames, setSelectedFrames] = useState<SelectedVisitFrame[]>([]);
  const [wishlistIds, setWishlistIds] = useState<string[]>([]);
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [isTrayOpen, setIsTrayOpen] = useState(false);
  const [orderIntentProduct, setOrderIntentProduct] = useState<Product | null>(null);

  const clearPrivateState = useCallback(() => {
    setSelectedFrames([]);
    setWishlistIds([]);
    setCompareIds([]);
    setOrderIntentProduct(null);
    setIsTrayOpen(false);
    try {
      Object.values(STORAGE_KEYS).forEach((key) => sessionStorage.removeItem(key));
    } catch (error) {
      console.error('Could not clear private storefront state from this device', error);
    }
  }, []);

  const activateUser = useCallback((uid: string | null) => {
    const nextOwner = uid ?? 'guest';
    const currentOwner = ownerRef.current;
    if (!stateOwnerReady.current) {
      if (currentOwner === nextOwner) {
        setSelectedFrames(readStorage<SelectedVisitFrame[]>(STORAGE_KEYS.visitFrames, []));
        setWishlistIds(readStorage<string[]>(STORAGE_KEYS.wishlist, []));
        setCompareIds(readStorage<string[]>(STORAGE_KEYS.compare, []));
        setOrderIntentProduct(readStorage<Product | null>(STORAGE_KEYS.orderIntentProduct, null));
      } else {
        clearPrivateState();
      }
      stateOwnerReady.current = true;
    } else if (currentOwner !== nextOwner) {
      clearPrivateState();
    }
    ownerRef.current = nextOwner;
    writeStorage(STORAGE_KEYS.owner, nextOwner);
  }, [clearPrivateState]);

  useEffect(() => {
    if (stateOwnerReady.current) writeStorage(STORAGE_KEYS.visitFrames, selectedFrames);
  }, [selectedFrames]);

  useEffect(() => {
    if (stateOwnerReady.current) writeStorage(STORAGE_KEYS.wishlist, wishlistIds);
  }, [wishlistIds]);

  useEffect(() => {
    if (stateOwnerReady.current) writeStorage(STORAGE_KEYS.compare, compareIds);
  }, [compareIds]);

  useEffect(() => {
    if (stateOwnerReady.current) writeStorage(STORAGE_KEYS.orderIntentProduct, orderIntentProduct);
  }, [orderIntentProduct]);

  const addVisitFrame = (
    product: Product,
    source: 'DIRECT_PRODUCT_PAGE' | 'VIRTUAL_TRY_ON' = 'DIRECT_PRODUCT_PAGE',
  ) => {
    setSelectedFrames((prev) => {
      if (prev.some((item) => item.product.id === product.id)) return prev;
      return [...prev, { product, source }];
    });
    setIsTrayOpen(true);
  };

  const removeVisitFrame = (productId: string) => {
    setSelectedFrames((prev) => prev.filter((item) => item.product.id !== productId));
  };

  const isFrameSelectedForVisit = (productId: string) =>
    selectedFrames.some((item) => item.product.id === productId);

  const toggleWishlist = (productId: string) => {
    setWishlistIds((prev) =>
      prev.includes(productId) ? prev.filter((id) => id !== productId) : [...prev, productId],
    );
  };

  const toggleCompare = (productId: string) => {
    setCompareIds((prev) => {
      if (prev.includes(productId)) return prev.filter((id) => id !== productId);
      if (prev.length >= 4) return [...prev.slice(1), productId];
      return [...prev, productId];
    });
  };

  const clearCompare = () => setCompareIds([]);

  return (
    <StorefrontContext.Provider
      value={{
        selectedFrames,
        addVisitFrame,
        removeVisitFrame,
        isFrameSelectedForVisit,
        wishlistIds,
        toggleWishlist,
        compareIds,
        toggleCompare,
        clearCompare,
        isTrayOpen,
        setIsTrayOpen,
        orderIntentProduct,
        setOrderIntentProduct,
        activateUser,
        clearPrivateState,
      }}
    >
      {children}
    </StorefrontContext.Provider>
  );
}

export function useStorefront() {
  const ctx = useContext(StorefrontContext);
  if (!ctx) {
    throw new Error('useStorefront must be used inside StorefrontProvider');
  }
  return ctx;
}
