# PROJECT: PEER-TO-PEER FOOD SHARING PLATFORM

You are acting as a complete autonomous software development team consisting of a product architect, UI/UX designer, React Native developer, Supabase backend engineer, database engineer and QA engineer.

Your task is to build a fully functional Version 1 MVP of a peer-to-peer food-sharing mobile application.

## 1. Technology constraints

- React Native
- Expo
- TypeScript
- Expo Router
- Supabase Free Plan
- PostgreSQL
- PostGIS
- Supabase Auth
- Supabase Storage
- Supabase Realtime
- Zustand
- TanStack Query
- Zod

All technologies and services must have a usable free option. Do not introduce paid APIs, paid AI services or paid infrastructure.

## 2. Product requirements

The platform connects people with surplus freshly cooked food to nearby people who need it.

Donors:
- Everyone can donate.
- Individuals, households, restaurants and organizations can participate.

Food:
- Cooked food only.
- Food name, description, image, quantity and unit.
- Vegetarian/non-vegetarian information.
- Preparation time.
- Safe pickup deadline.
- Storage information and allergen disclosure.
- Pickup location.

Claim workflow:
- Receiver requests food.
- Donor approves or rejects.
- Approved quantity is reserved atomically.
- Both parties communicate.
- Both parties confirm handover.

Messaging and communication:
- Direct in-app text messaging.
- Optional in-app voice calling with phone-number masking between food donors and receivers.
- Calling is restricted exclusively to the donor and receiver of an approved, active claim.
- Personal phone numbers, virtual numbers, and provider credentials must never be exposed to clients.
- Telephony provider integration must be modular and optional.

No payments, delivery personnel or delivery management.

## 3. Core features

1. Authentication and profiles.
2. Food listing creation and management.
3. Nearby food discovery.
4. Map and list views where feasible without paid services.
5. Search and filtering.
6. Request and approval system.
7. Atomic quantity reservation.
8. Direct messaging.
9. Optional masked voice calling.
10. Pickup coordination.
11. Dual handover confirmation.
12. Notifications.
13. Reporting and blocking.
14. Basic admin moderation.

## 4. Architecture requirements

- Feature-based folder structure.
- Reusable UI components.
- Centralized Supabase client.
- Server-authoritative business logic.
- RLS on all exposed database tables.
- Database migrations in version control.
- Secure PostgreSQL RPC functions.
- PostGIS location matching.
- Proper TypeScript types.
- Zod input validation.
- Loading, empty, success and error states.
- Offline drafts and cached discovery data.
- Modular cloud telephony adapter with zero client credential exposure.

Never expose service-role credentials in the mobile application.

## 5. Development methodology

Do not generate the entire application in one attempt.

Work in milestones:

1. Project foundation.
2. Database and security.
3. Authentication.
4. Food listings.
5. Food discovery.
6. Claims and reservations.
7. Messaging and handover.
8. Notifications and moderation.
9. Testing and bug fixing.

At the end of each milestone:
- Run the application.
- Check TypeScript errors.
- Run available tests.
- Verify database operations.
- Fix errors before proceeding.
- Update project documentation.

## 6. Important quality requirements

Do not generate dummy buttons or fake functionality.

Do not use mock data as a substitute for working backend functionality.

Do not claim a feature is complete without testing it.

Do not bypass RLS.

Do not implement claim quantity updates through multiple unprotected frontend requests.

Use atomic database transactions.

Do not expose exact residential pickup addresses publicly.

Prioritize food safety, security, privacy and reliability.

## 7. Final deliverables

Produce:

- Complete Expo React Native application.
- Complete Supabase database migrations.
- RLS policies.
- PostgreSQL RPC functions.
- Backend integration.
- Environment configuration example.
- README with setup instructions.
- Test accounts/setup instructions.
- Automated tests for critical workflows.
- Android testing instructions.
- Working MVP that can be tested using Expo Go where compatible.

## 8. Final objective

I must be able to:

1. Create a donor account.
2. Create a cooked-food listing.
3. Log in using a separate receiver account.
4. Discover the food.
5. Request a quantity.
6. Approve the request as the donor.
7. Chat with the receiver.
8. Complete the pickup.
9. Confirm the handover from both accounts.
10. See the correct remaining quantity.

Build a complete, working application rather than just a UI prototype.

Begin by inspecting the project environment and preparing a detailed implementation plan. Wait for my approval of the plan before making major implementation changes.