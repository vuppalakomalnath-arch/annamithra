import test from 'node:test';
import assert from 'node:assert/strict';

// Simulates the PostgreSQL stored procedure atomic transaction logic
class AtomicInventorySimulator {
  constructor(initialTotal) {
    this.totalQuantity = initialTotal;
    this.availableQuantity = initialTotal;
    this.reservedQuantity = 0;
    this.status = 'active';
    this.claims = new Map();
  }

  // Corresponds to request_food_claim RPC
  requestClaim(claimId, receiverId, requestedQuantity) {
    if (this.status !== 'active') {
      throw new Error('Listing is no longer active');
    }
    if (requestedQuantity <= 0) {
      throw new Error('Requested quantity must be positive');
    }
    if (requestedQuantity > this.availableQuantity) {
      throw new Error('Insufficient quantity available');
    }

    this.claims.set(claimId, {
      id: claimId,
      receiverId,
      quantity: requestedQuantity,
      status: 'pending',
      handoverOtp: null,
      donorConfirmed: false,
      receiverConfirmed: false,
    });
    return claimId;
  }

  // Corresponds to approve_food_claim RPC (SELECT ... FOR UPDATE row locking)
  approveClaim(claimId) {
    const claim = this.claims.get(claimId);
    if (!claim) throw new Error('Claim not found');
    if (claim.status !== 'pending') throw new Error('Claim is not pending');

    // Strict inventory re-check under lock
    if (this.availableQuantity < claim.quantity) {
      throw new Error('Race condition prevented: available quantity insufficient');
    }

    this.availableQuantity -= claim.quantity;
    this.reservedQuantity += claim.quantity;
    claim.status = 'approved';
    claim.handoverOtp = '849201';

    if (this.availableQuantity === 0) {
      this.status = 'fully_claimed';
    }

    return true;
  }

  // Corresponds to confirm_dual_handover RPC
  confirmHandover(claimId, role, otp = null) {
    const claim = this.claims.get(claimId);
    if (!claim) throw new Error('Claim not found');
    if (claim.status !== 'approved') throw new Error('Claim must be approved');

    if (role === 'receiver') {
      claim.receiverConfirmed = true;
    } else if (role === 'donor') {
      if (otp && otp !== claim.handoverOtp) {
        throw new Error('Invalid OTP code');
      }
      claim.donorConfirmed = true;
    }

    // Finalize when both confirmed or OTP validated
    if ((claim.donorConfirmed && claim.receiverConfirmed) || (role === 'donor' && otp === claim.handoverOtp)) {
      claim.status = 'completed';
      this.reservedQuantity = Math.max(0, this.reservedQuantity - claim.quantity);
      return { completed: true };
    }

    return { completed: false };
  }

  // Corresponds to cancel_food_claim RPC
  cancelClaim(claimId) {
    const claim = this.claims.get(claimId);
    if (!claim) throw new Error('Claim not found');

    if (claim.status === 'approved') {
      this.availableQuantity += claim.quantity;
      this.reservedQuantity -= claim.quantity;
      this.status = 'active';
    }
    claim.status = 'cancelled';
    return true;
  }
}

test('Atomic Claim: Request, Approval, and Reservation updates inventory cleanly', () => {
  const sim = new AtomicInventorySimulator(10);
  assert.equal(sim.availableQuantity, 10);
  assert.equal(sim.reservedQuantity, 0);

  // Receiver A requests 4 portions
  sim.requestClaim('claim_1', 'receiver_A', 4);
  assert.equal(sim.availableQuantity, 10, 'Request does not decrement until approved');

  // Donor approves Receiver A
  sim.approveClaim('claim_1');
  assert.equal(sim.availableQuantity, 6, 'Available deducted by 4');
  assert.equal(sim.reservedQuantity, 4, 'Reserved increased to 4');
  assert.equal(sim.status, 'active');

  // Receiver B requests remaining 6 portions
  sim.requestClaim('claim_2', 'receiver_B', 6);
  sim.approveClaim('claim_2');
  assert.equal(sim.availableQuantity, 0);
  assert.equal(sim.reservedQuantity, 10);
  assert.equal(sim.status, 'fully_claimed');
});

test('Atomic Claim: Prevents race condition / over-claiming beyond available quantity', () => {
  const sim = new AtomicInventorySimulator(5);

  // Receiver A and B both attempt to claim 4 concurrently
  sim.requestClaim('claim_A', 'receiver_A', 4);
  sim.requestClaim('claim_B', 'receiver_B', 4);

  // Donor approves A first
  sim.approveClaim('claim_A');
  assert.equal(sim.availableQuantity, 1);

  // Donor attempts to approve B (which asks for 4, but only 1 is left)
  assert.throws(() => {
    sim.approveClaim('claim_B');
  }, /Race condition prevented/);

  assert.equal(sim.availableQuantity, 1, 'Inventory remains uncorrupted');
});

test('Handover Protocol: Dual confirmation and OTP completion deducts reserved inventory', () => {
  const sim = new AtomicInventorySimulator(6);
  sim.requestClaim('claim_1', 'receiver_A', 3);
  sim.approveClaim('claim_1');

  assert.equal(sim.reservedQuantity, 3);

  // Receiver confirms pickup
  const res1 = sim.confirmHandover('claim_1', 'receiver');
  assert.equal(res1.completed, false);
  assert.equal(sim.reservedQuantity, 3);

  // Donor enters receiver OTP
  const res2 = sim.confirmHandover('claim_1', 'donor', '849201');
  assert.equal(res2.completed, true);
  assert.equal(sim.reservedQuantity, 0, 'Reserved quantity cleared on completion');
  assert.equal(sim.availableQuantity, 3, 'Available quantity reflects 3 remaining portions');
});

test('Cancellation: Returning approved claim refunds available inventory', () => {
  const sim = new AtomicInventorySimulator(4);
  sim.requestClaim('claim_1', 'receiver_A', 4);
  sim.approveClaim('claim_1');
  assert.equal(sim.availableQuantity, 0);
  assert.equal(sim.status, 'fully_claimed');

  // Receiver cancels
  sim.cancelClaim('claim_1');
  assert.equal(sim.availableQuantity, 4, 'Inventory refunded');
  assert.equal(sim.reservedQuantity, 0);
  assert.equal(sim.status, 'active', 'Listing re-activated');
});
