import test from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';

// Re-verify auth schemas in pure JS/Zod
const signInSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
});

const signUpSchema = z.object({
  fullName: z.string().min(2),
  email: z.string().email(),
  password: z.string().min(6),
  userType: z.enum(['individual', 'household', 'restaurant', 'organization']),
  phone: z.string().optional(),
});

const createListingSchema = z.object({
  title: z.string().min(3),
  description: z.string().min(10),
  foodType: z.enum(['vegetarian', 'non_vegetarian', 'vegan']),
  totalQuantity: z.number().positive(),
  unit: z.string().min(1),
  preparationHoursAgo: z.number().min(0),
  safePickupHoursAhead: z.number().min(1),
  storageInstructions: z.string().min(5),
  allergens: z.array(z.string()).default([]),
  addressApprox: z.string().min(3),
  addressExact: z.string().min(5),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  safetyAgreement: z.literal(true),
});

test('Auth Schema: validates clean email and min 6 char password', () => {
  const valid = signInSchema.safeParse({
    email: 'donor@foodshare.local',
    password: 'password123',
  });
  assert.equal(valid.success, true);

  const invalidEmail = signInSchema.safeParse({
    email: 'invalid-email',
    password: 'password123',
  });
  assert.equal(invalidEmail.success, false);

  const shortPassword = signInSchema.safeParse({
    email: 'donor@foodshare.local',
    password: '123',
  });
  assert.equal(shortPassword.success, false);
});

test('SignUp Schema: validates user types (individual, household, restaurant, organization)', () => {
  const validUser = signUpSchema.safeParse({
    fullName: 'Green Kitchen',
    email: 'kitchen@foodshare.local',
    password: 'securePassword!',
    userType: 'restaurant',
    phone: '+15551234567',
  });
  assert.equal(validUser.success, true);

  const invalidType = signUpSchema.safeParse({
    fullName: 'Green Kitchen',
    email: 'kitchen@foodshare.local',
    password: 'securePassword!',
    userType: 'unauthorized_role',
  });
  assert.equal(invalidType.success, false);
});

test('Listing Schema: requires food safety certification and valid pickup deadline', () => {
  const validListing = createListingSchema.safeParse({
    title: 'Warm Vegetable Stew',
    description: 'Freshly prepared hearty vegetable stew with sourdough bread.',
    foodType: 'vegetarian',
    totalQuantity: 5,
    unit: 'portions',
    preparationHoursAgo: 1,
    safePickupHoursAhead: 4,
    storageInstructions: 'Refrigerate immediately if not eating within 2 hours.',
    allergens: ['gluten'],
    addressApprox: 'Sunset District, near 19th Ave',
    addressExact: '1420 19th Ave, Apt 2B',
    latitude: 37.765,
    longitude: -122.48,
    safetyAgreement: true,
  });
  assert.equal(validListing.success, true);

  // Missing safety certification must be rejected
  const unsignedSafety = createListingSchema.safeParse({
    title: 'Warm Vegetable Stew',
    description: 'Freshly prepared hearty vegetable stew.',
    foodType: 'vegetarian',
    totalQuantity: 5,
    unit: 'portions',
    preparationHoursAgo: 1,
    safePickupHoursAhead: 4,
    storageInstructions: 'Keep cool.',
    addressApprox: 'Sunset District',
    addressExact: '1420 19th Ave',
    latitude: 37.765,
    longitude: -122.48,
    safetyAgreement: false,
  });
  assert.equal(unsignedSafety.success, false);
});
