# RamiMarket

A market application with a backend and frontend.

## Project Structure

- **Backend**: Node.js server and API
- **Frontend**: React application

## Getting Started

1. Navigate to the Backend folder, copy `.env.example` to `.env` and fill in the two secrets. MongoDB has to be running. Then run `npm install` then `npm start`.
2. Navigate to the Frontend folder and run `npm install` then `npm run dev`.

## Admins

Everyone registers as a normal user. To make an account an admin, run this in the Backend folder:

    npm run make-admin -- someone@example.com

## Order statuses

An admin moves an order along with `PATCH /api/orders/:id/status`:
pending, paid, shipped, delivered. Pending and paid orders can also be cancelled.
