import { z } from 'zod';
import { COMMON_ALLERGENS } from '../../../types/models';

export const createListingSchema = z
  .object({
    title: z.string().min(3, 'Title must be at least 3 characters'),
    description: z.string().min(10, 'Description must be at least 10 characters'),
    foodType: z.enum(['vegetarian', 'non_vegetarian', 'vegan']),
    totalQuantity: z.number().positive('Quantity must be greater than 0'),
    unit: z.string().min(1, 'Unit is required (e.g. portions, boxes, meals)'),
    preparationHoursAgo: z.number().min(0, 'Preparation time must be valid'),
    safePickupHoursAhead: z.number().min(1, 'Safe pickup deadline must be at least 1 hour in the future'),
    storageInstructions: z.string().min(5, 'Storage instructions are required for food safety'),
    allergens: z.array(z.enum(COMMON_ALLERGENS)).default([]),
    addressApprox: z.string().min(3, 'Approximate area or neighborhood is required'),
    addressExact: z.string().min(5, 'Exact address is required for pickup coordination'),
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
    images: z.array(z.string()).default([]),
    safetyAgreement: z.literal(true, {
      errorMap: () => ({ message: 'You must certify the food was hygienically prepared' }),
    }),
  });

export type CreateListingInput = z.infer<typeof createListingSchema>;
