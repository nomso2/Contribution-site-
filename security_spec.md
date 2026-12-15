# Security Specification: Nomso Meal Table (`@nomso`)

## 1. Data Invariants
1. **Storefront & Bachs Receiving Isolation**: `/creators/{creatorId}` contains ONLY public storefront metadata and public Bachs payment destination details (`bachsPaymentLink`, `bachsAccountNumber`, `bachsBankName`, `bachsAccountName`). No private email, phone, or API secret keys are ever stored in Firestore. Only the verified bootstrapped admin (`obunmachinomso2@gmail.com` with `email_verified == true`) may create, update, or delete `/creators/{creatorId}` or `/menuItems/{itemId}`.
2. **Immutable Gift Ledger**: Once a supporter creates a `/mealGifts/{giftId}` record, the core transaction fields (`supporterName`, `dishSummary`, `dishIds`, `amountNgn`, `amountUsd`, `currency`, `paymentMethod`, `paymentReference`, `note`, `senderUid`, `createdAt`) are permanently immutable.
3. **Strict State & Reply Control**: Non-admin supporters cannot forge `status: 'verified'` on creation (`status` must start as `'pledged'` unless written by Admin) and cannot inject `creatorReply` (`creatorReply` must be `''` on creation). Only Admin can transition `status` to `'verified'` or set `creatorReply`.
4. **Bounded Cheer Updates**: Public cheer increments on `/mealGifts/{giftId}` may only modify `['cheersCount', 'updatedAt']` with `cheersCount == existing().cheersCount + 1` and `updatedAt == request.time`.
5. **Bounded Payload & Path IDs**: Every document ID must pass `isValidId(id)` (`^[a-zA-Z0-9_\-]+$`, max 128 chars), every string enforces explicit `.size()` bounds, and `dishIds` is strictly bounded to `<= 10` string IDs.

## 2. The Dirty Dozen Adversarial Payloads
1. **Unauthenticated Creator Profile Hijack**: Non-admin attempts to update `bachsAccountNumber` on `/creators/nomso` -> `PERMISSION_DENIED`.
2. **Unverified Admin Email Spoof**: User with `email == 'obunmachinomso2@gmail.com'` and `email_verified == false` attempts to modify `/menuItems/jollof` -> `PERMISSION_DENIED`.
3. **Menu Price Tampering**: Non-admin attempts to set `priceNgn: 1` on `/menuItems/jollof` -> `PERMISSION_DENIED`.
4. **Shadow Field Injection on Gift Creation**: Supporter creates `/mealGifts/g1` with extra field `isAdminApproved: true` -> `PERMISSION_DENIED` (`hasOnly`).
5. **Fake Verified Status on Creation**: Non-admin creates `/mealGifts/g2` with `status: 'verified'` -> `PERMISSION_DENIED`.
6. **Fake Creator Reply on Creation**: Non-admin creates `/mealGifts/g3` with `creatorReply: 'Verified!'` -> `PERMISSION_DENIED`.
7. **Timestamp Forgery**: Supporter creates `/mealGifts/g4` with backdated `createdAt` (`!= request.time`) -> `PERMISSION_DENIED`.
8. **Sender UID Spoofing**: Signed-in user A creates `/mealGifts/g5` with `senderUid: 'user_B'` -> `PERMISSION_DENIED`.
9. **Path ID Poisoning**: Attacker writes `/mealGifts/` with 500-char ID or invalid characters -> `PERMISSION_DENIED`.
10. **Unbounded Array / Payload Exhaustion**: Supporter submits `dishIds` with 50 items or `note` with 5,000 characters -> `PERMISSION_DENIED`.
11. **Cheer Counter Jump Attack**: Attacker updates `/mealGifts/g1` setting `cheersCount: 99999` instead of `+1` -> `PERMISSION_DENIED`.
12. **Immutable Amount Mutation**: Attacker updates `/mealGifts/g1` changing `amountNgn` alongside `cheersCount` -> `PERMISSION_DENIED`.
