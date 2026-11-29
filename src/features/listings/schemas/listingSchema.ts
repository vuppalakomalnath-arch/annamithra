import { z } from 'zod';
import { COMMON_ALLERGENS } from '../../../types/models';
import { isSafeHttpsUrl } from '../../../utils/urlValidation';

export const createListingSchema = z
  .object({
    title: z.string().trim().min(3, 'Title must be at least 3 characters').max(120, 'Title cannot exceed 120 characters'),
    description: z.string().trim().min(10, 'Description must be at least 10 characters').max(2000, 'Description cannot exceed 2000 characters'),
    foodType: z.enum(['vegetarian', 'non_vegetarian', 'vegan']),
    totalQuantity: z.number().positive('Quantity must be greater than 0').max(10000, 'Quantity cannot exceed 10000'),
    unit: z.string().trim().min(1, 'Unit is required (e.g. portions, boxes, meals)').max(30, 'Unit cannot exceed 30 characters'),
    preparationHoursAgo: z.number().min(0, 'Preparation time must be valid').max(168, 'Preparation window cannot exceed 7 days'),
    safePickupHoursAhead: z.number().min(1, 'Safe pickup deadline must be at least 1 hour in the future').max(168, 'Pickup deadline cannot exceed 7 days'),
    storageInstructions: z.string().trim().min(5, 'Storage instructions are required for food safety').max(500, 'Storage instructions cannot exceed 500 characters'),
    allergens: z.array(z.enum(COMMON_ALLERGENS)).max(20).default([]),
    addressApprox: z.string().trim().min(3, 'Approximate area or neighborhood is required').max(200, 'Approximate address cannot exceed 200 characters'),
    addressExact: z.string().trim().min(5, 'Exact address is required for pickup coordination').max(300, 'Exact address cannot exceed 300 characters'),
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
    images: z
      .array(
        z.string().refine((val) => isSafeHttpsUrl(val), {
          message: 'Image URLs must use HTTPS',
        })
      )
      .max(5, 'Maximum 5 images allowed per listing')
      .default([]),
    safetyAgreement: z.literal(true, {
      error: 'You must certify the food was hygienically prepared',
    }),
  });

export type CreateListingInput = z.infer<typeof createListingSchema>;
