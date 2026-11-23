# FoodShare: Peer-to-Peer Food Sharing Platform (V1 MVP)

> A production-grade mobile application connecting people, households, and local restaurants with surplus freshly cooked meals to neighbors who need them. Built with zero paid APIs, strict atomic database transactions, server-authoritative business logic, and PostGIS location privacy.

---

## 1. Technology Stack

- **Mobile Framework**: React Native (Expo SDK 58, Expo Router)
- **Language**: TypeScript (Strict Mode)
- **Backend & Database**: Supabase (PostgreSQL, PostGIS, Supabase Auth, Supabase Storage, Supabase Realtime)
- **State Management**: Zustand (Global Auth, Location & Offline Drafts with AsyncStorage)
- **Data Fetching & Cache**: TanStack Query (React Query)
- **Input Validation**: Zod
- **Map & Proximity Engine**: PostGIS `ST_DWithin` & `ST_Distance` on backend + Leaflet / OpenStreetMap in WebView (100% free, zero paid API keys)
- **Icons**: `@expo/vector-icons`

---

## 2. Security & Food Safety Highlights

1. **Atomic Concurrency & Row Locking**:
   - Claim approvals execute strictly inside a PostgreSQL `SECURITY DEFINER` function with `SELECT ... FOR UPDATE` row locks.
   - Prevents race conditions and double-claims when multiple receivers request the same dish simultaneously.
2. **Privacy by Design**:
   - Donors' exact street addresses and high-precision coordinates are never exposed in public discovery feeds.
   - Non-approved users only see approximate neighborhoods (fuzzed to ~500m-1km) and server-calculated distance in km.
   - The exact pickup address is unlocked exclusively for receivers whose claim was approved by the donor.
3. **Dual Handover Verification Protocol**:
   - When a claim is approved, the receiver is issued a unique 6-digit Handover Code (OTP).
   - At pickup, the donor verifies the receiver's code or both independently confirm handover.
   - Once verified, the reserved inventory is finalized atomically.
4. **Zero Paid Infrastructure**:
   - No paid AI services, no Google Cloud Maps billing keys required. Uses native PostGIS queries and OpenStreetMap tiles.
   - Never exposes service-role keys in the client bundle. Only `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` are used.

---

## 3. Quick Start & Setup

### Prerequisites
- Node.js (v18+)
- npm or yarn
- Expo Go app on your physical mobile device (Android / iOS) OR an Android Studio Emulator

### Step 1: Install Dependencies
```bash
npm install
```

### Step 2: Environment Configuration
Copy `.env.example` to `.env`:
```bash
cp .env.example .env
```
Update with your Supabase project credentials:
```env
EXPO_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=your-anon-public-key
```

### Step 3: Run Database Migrations
In your Supabase project dashboard SQL Editor (or via Supabase CLI `supabase db push`), execute the migrations in `supabase/migrations/` in numerical order:
1. `supabase/migrations/20261123000001_initial_schema.sql` (Tables & triggers)
2. `supabase/migrations/20261123000002_postgis_and_rpc.sql` (PostGIS spatial indexes & discovery RPC)
3. `supabase/migrations/20261123000003_atomic_claims_and_reservations.sql` (Atomic transaction RPCs)
4. `supabase/migrations/20261123000004_rls_security_policies.sql` (Row-Level Security & Realtime)
5. *(Optional)* `supabase/seed.sql` to populate sample listings and profiles.

### Step 4: Start the Expo Development Server
```bash
npm start
```
- Press `a` in terminal to open in Android Emulator.
- Press `w` in terminal to open in Web browser.
- Scan the QR code using the Expo Go camera on Android or iPhone.

---

## 4. Step-by-Step 10-Step Workflow Verification

The platform enables complete verification of the end-to-end user story:

| Step | Action | How to Test | Expected Result |
| :---: | :--- | :--- | :--- |
| **1** | **Create Donor Account** | Go to Profile tab -> Sign In -> "Sign Up". Select "Restaurant" or "Household", enter name (e.g. "Mama's Kitchen"), email, and password. | Account is created in Supabase Auth & public `profiles` table. |
| **2** | **Create Cooked-Food Listing** | Tap "Donate" tab. Fill in food name (e.g. "Vegetable Biryani"), 6 portions, safe pickup deadline (4 hours ahead), storage instructions, allergen tags, and certify safety. Tap "Publish". | Listing is created in `food_listings` with PostGIS point. Offline draft is cleared. |
| **3** | **Log in using Separate Receiver Account** | Go to Profile tab -> "Quick Testing Switcher" -> tap "Switch to Receiver" (or register a new receiver account). | Profile switches immediately to receiver persona. |
| **4** | **Discover the Food** | Open "Discover" tab. Toggle between "List" and "Map" view. Filter by dietary preference or distance. | The newly created listing appears with approximate area (exact address hidden) and distance. |
| **5** | **Request a Quantity** | Tap on the food listing card -> tap "Request Food". Select 2 portions and enter note "Can pick up at 6pm". | Claim is created with status `pending`. Donor receives an in-app notification. |
| **6** | **Approve Request as Donor** | Switch back to Donor account. Open "Activity" tab -> "Incoming Requests". Tap "Approve & Reserve". | `approve_food_claim` RPC executes atomically: `available_quantity` drops from 6 to 4; `reserved_quantity` becomes 2; OTP code is generated. |
| **7** | **Chat with the Receiver** | Tap "Chat" button or open "Messages" tab. Send a message: "See you at the lobby door". | Realtime message appears instantly on both accounts via Supabase Realtime channel. |
| **8** | **Coordinate Pickup** | Switch to Receiver account. Open "Activity" -> tap the approved claim. | Exact residential address is now revealed. Receiver sees their 6-digit Handover Code (OTP). |
| **9** | **Confirm Handover (Dual Confirmation)** | Receiver taps "I Have Received This Food". Donor enters the receiver's 6-digit OTP (or taps "Confirm Handover Directly"). | `confirm_dual_handover` RPC marks claim as `completed`. Reserved quantity is finalized. |
| **10** | **Verify Remaining Quantity** | View the listing in "Activity" -> "My Donations" or Discover feed. | Remaining quantity displays exactly 4 portions left. |

---

## 5. Automated Tests

Run the unit and integration test suite:
```bash
npm test
```
The test suite validates:
- Zod schema bounds and mandatory food safety agreements.
- Atomic inventory reservation and race condition / over-claim prevention.
- Dual-confirmation handover protocol and OTP validation.
- PostGIS Haversine distance calculations and location privacy boundaries.

To run TypeScript verification:
```bash
npm run ts:check
```
