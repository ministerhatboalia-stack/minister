Minister ERP & Order Code System
Repository for SR Electronics Park (DEAL002905 — Hatboalia Bazar, Alamdanga, Chuadanga), containing the Node.js/SQLite ERP backend server, Luhn Mod-N order code generator, and frontend web files.
Repository Contents
Minister ERP Server.js — Express + SQLite backend with /health, /api/v1/payment/webhook (idempotent payment posting and optional Bengali notification via Gemini), and /api/v1/sync/override-ledger (HMAC-SHA256 signature check, ledger override synchronization, and audit logging).
orderCodeGenerator.js — Order code generator and validator using a safe alphabet, UTC date stamp, and Luhn Mod-N check character.
index.html & script.js — Frontend interface and client-side scripts (used with GitHub Pages for static hosting).
package.json — Node.js dependencies and start / dev scripts.
.env.example — Template for required environment variables (never commit a real .env file).
.gitignore — Ignores node_modules/, .env files, SQLite database/journal files, logs, and local editor files.
Environment Setup
