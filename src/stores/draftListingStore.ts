import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { FoodType, Allergen } from '../types/models';

const DRAFT_STORAGE_KEY = '@foodshare_listing_draft';

export interface ListingDraft {
  title: string;
  description: string;
  foodType: FoodType;
  totalQuantity: string;
  unit: string;
  preparationHoursAgo: number;
  safePickupHoursAhead: number;
  storageInstructions: string;
  allergens: Allergen[];
  addressApprox: string;
  addressExact: string;
  latitude: number | null;
  longitude: number | null;
  images: string[];
}

const defaultDraft: ListingDraft = {
  title: '',
  description: '',
  foodType: 'vegetarian',
  totalQuantity: '4',
  unit: 'portions',
  preparationHoursAgo: 1,
  safePickupHoursAhead: 4,
  storageInstructions: 'Keep refrigerated until pickup. Reheat thoroughly before eating.',
  allergens: [],
  addressApprox: '',
  addressExact: '',
  latitude: null,
  longitude: null,
  images: [],
};

interface DraftState {
  draft: ListingDraft;
  isLoaded: boolean;
  updateDraft: (updates: Partial<ListingDraft>) => Promise<void>;
  clearDraft: () => Promise<void>;
  loadDraft: () => Promise<void>;
}

export const useDraftListingStore = create<DraftState>((set, get) => ({
  draft: defaultDraft,
  isLoaded: false,

  updateDraft: async (updates) => {
    const newDraft = { ...get().draft, ...updates };
    set({ draft: newDraft });
    try {
      await AsyncStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(newDraft));
    } catch (e) {
      console.warn('Failed to save offline listing draft:', e);
    }
  },

  clearDraft: async () => {
    set({ draft: defaultDraft });
    try {
      await AsyncStorage.removeItem(DRAFT_STORAGE_KEY);
    } catch (e) {
      console.warn('Failed to clear offline listing draft:', e);
    }
  },

  loadDraft: async () => {
    try {
      const stored = await AsyncStorage.getItem(DRAFT_STORAGE_KEY);
      if (stored) {
        set({ draft: { ...defaultDraft, ...JSON.parse(stored) }, isLoaded: true });
        return;
      }
    } catch (e) {
      console.warn('Failed to load draft from storage:', e);
    }
    set({ isLoaded: true });
  },
}));
