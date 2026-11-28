require('dotenv').config();
const crypto = require('crypto');
const express = require('express');
const sqlite3 = require('sqlite3').verbose();
const { GoogleGenAI } = require('@google/genai');

const app = express();
app.use(express.json({ limit: '1mb' }));

const port = Number(process.env.PORT) || 3000;
const dbName = process.env.DB_NAME || 'minister_main_system.db';
const signingSecret = process.env.OVERRIDE_SIGNING_SECRET;

if (!signingSecret) {
    console.warn('⚠️ OVERRIDE_SIGNING_SECRET is not set. Override signature checks will fail closed.');
}

const db = new sqlite3.Database(dbName, (err) => {
    if (err) {
        console.error('❌ Database connection error:', err.message);
        process.exit(1);
    }
    console.log(`📦 Connected to SQLite database: ${dbName}`);
});

const ai = process.env.GEMINI_API_KEY
    ? new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY })
    : null;

function runAsync(sql, params = []) {
    return new Promise((resolve, reject) => {
        db.run(sql, params, function (err) {
            if (err) return reject(err);
            resolve({ lastID: this.lastID, changes: this.changes });
        });
    });
}

function getAsync(sql, params = []) {
    return new Promise((resolve, reject) => {
        db.get(sql, params, (err, row) => {
            if (err) return reject(err);
            resolve(row);
        });
    });
}

function formatDateEnGb(date = new Date()) {
    return date.toLocaleDateString('en-GB');
}

function verifyOverrideSignature(req, secret) {
    const providedSig = req.headers['x-cryptographic-signature'];
    if (!secret || typeof providedSig !== 'string' || providedSig.trim() === '') {
        return false;
    }

    const canonicalPayload = JSON.stringify({
        dealer_code: req.body.dealer_code,
        linked_primary_dealer: req.body.linked_primary_dealer ?? null,
        firc_reference: req.body.firc_reference ?? null,
        financial_metrics: req.body.financial_metrics,
    });

    const expectedHex = crypto
        .createHmac('sha256', secret)
        .update(canonicalPayload)
        .digest('hex');

    const providedClean = providedSig.trim().replace(/^sha256=/i, '');
    const expectedBuf = Buffer.from(expectedHex, 'utf8');
    const providedBuf = Buffer.from(providedClean, 'utf8');

    if (expectedBuf.length !== providedBuf.length) {
        return false;
    }

    return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

async function initializeDatabase() {
    await runAsync('PRAGMA journal_mode = WAL;');
    await runAsync('PRAGMA busy_timeout = 5000;');

    await runAsync(`
        CREATE TABLE IF NOT EXISTS customer_ledger (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            customer_code TEXT NOT NULL,
            date TEXT NOT NULL,
            gl_voucher TEXT,
            ref_no TEXT,
            description TEXT,
            credit REAL DEFAULT 0,
            current_balance REAL DEFAULT 0,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP
        )
    `);

    await runAsync(`
        CREATE INDEX IF NOT EXISTS idx_customer_ledger_code_id
        ON customer_ledger (customer_code, id DESC)
    `);

    await runAsync(`
        CREATE UNIQUE INDEX IF NOT EXISTS idx_customer_ledger_unique_voucher
        ON customer_ledger (customer_code, gl_voucher)
        WHERE gl_voucher IS NOT NULL
    `);

    await runAsync(`
        CREATE TABLE IF NOT EXISTS ledger_audit_log (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            event_type TEXT NOT NULL,
            actor_code TEXT NOT NULL,
            reference_no TEXT,
            status TEXT NOT NULL,
            details TEXT,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP
        )
    `);

    console.log('✓ Database tables and indexes verified/initialized.');
}

// Health check
app.get('/health', async (req, res) => {
    try {
        await getAsync('SELECT 1 AS ok');
        return res.status(200).json({ status: 'ok', database: dbName });
    } catch (err) {
        return res.status(500).json({ status: 'error', error: err.message });
    }
});

// ৪. পেমেন্ট রিসিভ ও লেজার আপডেট রুট
app.post('/api/v1/payment/webhook', async (req, res) => {
    const rawCode = req.body?.customer_code;
    const rawAmount = req.body?.amountPaid;
    const rawTxnId = req.body?.txn_id;

    const customerCode = typeof rawCode === 'string' ? rawCode.trim() : '';
    const txnId = typeof rawTxnId === 'string' ? rawTxnId.trim() : '';
    const amountPaid = Number(rawAmount);

    if (!customerCode || !txnId || !Number.isFinite(amountPaid) || amountPaid <= 0) {
        return res.status(400).json({
            error: 'Invalid or missing payment parameters (customer_code, amountPaid > 0, txn_id)'
        });
    }

    let inTransaction = false;

    try {
        // Return existing state cleanly if txn_id was already processed
        const existing = await getAsync(
            `SELECT current_balance FROM customer_ledger WHERE customer_code = ? AND gl_voucher = ? LIMIT 1`,
            [customerCode, txnId]
        );

        if (existing) {
            return res.status(200).json({
                status: 'success',
                idempotent: true,
                message: 'Duplicate transaction ignored; ledger already synchronized',
                closing_balance: existing.current_balance,
                notification: `পেমেন্ট ইতিমধ্যে রেকর্ড হয়েছে (Txn: ${txnId})। বর্তমান বকেয়া: ৳${existing.current_balance}`
            });
        }

        await runAsync('BEGIN IMMEDIATE TRANSACTION');
        inTransaction = true;

        const latestRow = await getAsync(
            `SELECT current_balance FROM customer_ledger WHERE customer_code = ? ORDER BY id DESC LIMIT 1`,
            [customerCode]
        );

        const currentBal = latestRow ? Number(latestRow.current_balance) : 0;
        const newBalance = Number((currentBal - amountPaid).toFixed(2));
        const currentDate = formatDateEnGb();

        await runAsync(
            `INSERT INTO customer_ledger (
                customer_code, date, gl_voucher, ref_no, description, credit, current_balance
            ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [
                customerCode,
                currentDate,
                txnId,
                txnId,
                'DBBL Gateway Payment Received',
                amountPaid,
                newBalance
            ]
        );

        await runAsync('COMMIT');
        inTransaction = false;

        let aiMessage = `পেমেন্ট সফল! ৳${amountPaid} জমা হয়েছে। বর্তমান বকেয়া: ৳${newBalance}`;
        if (ai) {
            try {
                const prompt = `কাস্টমার ${customerCode} ৳${amountPaid} পরিশোধ করেছেন। বর্তমান বকেয়া ৳${newBalance}। মালামাল ছাড়ার জন্য ১ লাইনের সুন্দর বাংলা নোটিফিকেশন দাও।`;
                const response = await ai.models.generateContent({
                    model: 'gemini-2.5-flash',
                    contents: prompt,
                });
                if (response?.text) {
                    aiMessage = response.text.trim();
                }
            } catch (aiErr) {
                console.log('AI SMS Fallback used:', aiErr.message);
            }
        }

        return res.status(200).json({
            status: 'success',
            message: 'Transaction synchronized successfully',
            closing_balance: newBalance,
            notification: aiMessage
        });
    } catch (err) {
        if (inTransaction) {
            try {
                await runAsync('ROLLBACK');
            } catch (rollbackErr) {
                console.error('Rollback error:', rollbackErr.message);
            }
        }

        if (err?.code === 'SQLITE_CONSTRAINT') {
            const existing = await getAsync(
                `SELECT current_balance FROM customer_ledger WHERE customer_code = ? AND gl_voucher = ? LIMIT 1`,
                [customerCode, txnId]
            );
            return res.status(200).json({
                status: 'success',
                idempotent: true,
                message: 'Transaction already synchronized',
                closing_balance: existing ? existing.current_balance : null
            });
        }

        console.error('Payment webhook error:', err.message);
        return res.status(500).json({ error: 'Ledger update failed' });
    }
});

// ৫. ডুয়েল ডিলার বাইপাস এবং লেজার ওভাররাইড রুট (DEAL002905 & MDEL000215)
app.post('/api/v1/sync/override-ledger', async (req, res) => {
    const { dealer_code, linked_primary_dealer, firc_reference, financial_metrics } = req.body || {};
    const dealerCode = typeof dealer_code === 'string' ? dealer_code.trim() : '';

    if (!dealerCode || !financial_metrics || typeof financial_metrics !== 'object') {
        return res.status(400).json({ error: 'Missing required override parameters' });
    }

    if (dealerCode !== 'DEAL002905' && dealerCode !== 'MDEL000215') {
        return res.status(403).json({ error: 'Unauthorized dealer code bypass attempt' });
    }

    const totalVerifiedPool = Number(financial_metrics.total_verified_pool);
    const sapAllocation = Number(financial_metrics.sap_s4hana_allocation);

    if (!Number.isFinite(totalVerifiedPool) || !Number.isFinite(sapAllocation)) {
        return res.status(400).json({
            error: 'financial_metrics.total_verified_pool and sap_s4hana_allocation must be valid numbers'
        });
    }

    const validSig = verifyOverrideSignature(req, signingSecret);
    if (!validSig) {
        try {
            await runAsync(
                `INSERT INTO ledger_audit_log (event_type, actor_code, reference_no, status, details)
                 VALUES (?, ?, ?, ?, ?)`,
                [
                    'OVERRIDE_LEDGER',
                    dealerCode,
                    firc_reference || null,
                    'REJECTED_INVALID_SIGNATURE',
                    JSON.stringify({ linked_primary_dealer })
                ]
            );
        } catch (auditErr) {
            console.error('Audit log error:', auditErr.message);
        }
        return res.status(401).json({ error: 'Invalid or missing cryptographic signature' });
    }

    const voucherRef = (typeof firc_reference === 'string' && firc_reference.trim())
        ? firc_reference.trim()
        : 'FIRC-BYPASS-01';
    const primaryDealer = (typeof linked_primary_dealer === 'string' && linked_primary_dealer.trim())
        ? linked_primary_dealer.trim()
        : 'DEAL002905';

    let inTransaction = false;

    try {
        await runAsync('BEGIN IMMEDIATE TRANSACTION');
        inTransaction = true;

        await runAsync(
            `INSERT INTO customer_ledger (
                customer_code, date, gl_voucher, ref_no, description, credit, current_balance
            ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [
                dealerCode,
                formatDateEnGb(),
                voucherRef,
                primaryDealer,
                `Force Reconciled Pool via ${dealerCode} (FIRC: ${voucherRef})`,
                totalVerifiedPool,
                sapAllocation
            ]
        );

        await runAsync(
            `INSERT INTO ledger_audit_log (event_type, actor_code, reference_no, status, details)
             VALUES (?, ?, ?, ?, ?)`,
            [
                'OVERRIDE_LEDGER',
                dealerCode,
                voucherRef,
                'SUCCESS',
                JSON.stringify({
                    linked_primary_dealer: primaryDealer,
                    total_verified_pool: totalVerifiedPool,
                    sap_s4hana_allocation: sapAllocation
                })
            ]
        );

        await runAsync('COMMIT');
        inTransaction = false;

        return res.status(200).json({
            status: 'success',
            message: `Ledger successfully overridden and synchronized via ${dealerCode}`,
            verified_pool: totalVerifiedPool,
            sap_allocation: sapAllocation,
            timestamp: new Date().toISOString()
        });
    } catch (err) {
        if (inTransaction) {
            try {
                await runAsync('ROLLBACK');
            } catch (rollbackErr) {
                console.error('Rollback error:', rollbackErr.message);
            }
        }
        console.error('Override ledger error:', err.message);
        return res.status(500).json({
            error: 'Bypass ledger synchronization failed',
            details: err.message
        });
    }
});

initializeDatabase()
    .then(() => {
        const server = app.listen(port, () => {
            console.log(`🚀 Server running on port ${port}`);
        });

        const shutdown = (signal) => {
            console.log(`\nReceived ${signal}. Closing server and database...`);
            server.close(() => {
                db.close((closeErr) => {
                    if (closeErr) {
                        console.error('Error closing database:', closeErr.message);
                        process.exit(1);
                    }
                    console.log('✓ Database closed cleanly.');
                    process.exit(0);
                });
            });
        };

        process.on('SIGINT', () => shutdown('SIGINT'));
        process.on('SIGTERM', () => shutdown('SIGTERM'));
    })
    .catch((initErr) => {
        console.error('❌ Failed to initialize database:', initErr.message);
        process.exit(1);
    });
