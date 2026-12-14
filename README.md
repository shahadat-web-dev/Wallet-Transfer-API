# Wallet Transfer API

Node.js + Express + MongoDB (Mongoose) wallet transfer API featuring:
- Wallet and Transaction models
- MongoDB multi-document transaction for atomic debit and credit
- Conditional debit to prevent negative balances
- `Idempotency-Key` support to prevent duplicate transfers
- JWT authentication middleware

## Requirements

- Node.js 18+
- MongoDB Atlas or a MongoDB replica set
- A JWT issued by your authentication system

> Multi-document transactions do not work on a standalone MongoDB server. Use Atlas or a replica set.

## Setup

```bash
npm install
```

Copy `.env.example` to `.env` and set:

```env
PORT=5000
MONGODB_URI=your_replica_set_or_atlas_connection_string
JWT_SECRET=your_long_random_secret
```

Start the API:

```bash
npm run dev
```

## Authentication integration

This project expects a JWT whose payload contains the authenticated user's MongoDB ID in `id`, `userId`, or `_id`.

The `User` model is assumed to exist in your application because `Wallet.userId`, `Transaction.from`, and `Transaction.to` reference `User`. Connect your existing signup/login system and issue compatible JWTs.

Create one wallet per user when the user account is created:

```js
await Wallet.create({ userId: user._id, balance: 0 });
```

Ensure the Wallet and Transaction indexes have been created before testing. Mongoose normally creates indexes automatically when `autoIndex` is enabled.

## Endpoint

`POST /api/wallet/transfer`

Headers:

```text
Authorization: Bearer YOUR_JWT
Content-Type: application/json
Idempotency-Key: unique-request-key-001
```

Body:

```json
{
  "toUserId": "RECEIVER_USER_OBJECT_ID",
  "amount": 250
}
```

The sender is taken from the verified JWT; clients cannot choose the sender ID.

### Responses

- `200`: transfer succeeded, or a previous successful result is replayed
- `400`: invalid input or insufficient balance
- `401`: missing/invalid JWT
- `404`: receiver wallet not found
- `409`: same idempotency key reused with different request data
- `500`: unexpected server error

A failed insufficient-balance attempt is also recorded against its idempotency key. Retrying that same key returns the original failed result. Use a new key for a new attempt.

## Important notes

- Keep `.env` private; never commit credentials.
- The idempotency key has a unique database index.
- A request fingerprint prevents reusing the same key for a different recipient or amount.
- For production money systems, use integer minor units (e.g. paisa/cents) or a decimal type rather than floating-point amounts, and add audit logging and comprehensive concurrency tests.
