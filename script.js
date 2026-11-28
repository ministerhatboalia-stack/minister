// আপনার অফিশিয়াল লেজার ডেটাসেট (প্রতিটি কোম্পানির স্টেটমেন্ট টেবিলসহ)
const defaultCorporateData = {
    dealerCode: "DEAL002905",
    companies: {
        parks: {
            name: "PARKS (S.R. Park Statement)",
            openingBalance: 323077.20,
            transactions: [
                { date: "2026-07-01", particulars: "Opening Balance Brought Forward", debit: 0, credit: 0 },
                { date: "2026-07-05", particulars: "Bill Invoice #P-1042", debit: 228469.40, credit: 0 },
                { date: "2026-07-20", particulars: "Bank Deposit / Payment Collection", debit: 0, credit: 551546.60 }
            ]
        },
        ele: {
            name: "ELE (Minister Hi-Tech Statement)",
            openingBalance: 773125.50,
            transactions: [
                { date: "2026-07-01", particulars: "Opening Balance Brought Forward", debit: 0, credit: 0 },
                { date: "2026-07-10", particulars: "Official Goods Supply Bill", debit: 3082821.90, credit: 0 },
                { date: "2026-07-25", particulars: "Dealer Payment / Collection Adjustment", debit: 0, credit: 2545773.00 }
            ]
        },
        myone: {
            name: "MYONE Electronics Statement",
            openingBalance: 319575.00,
            transactions: [
                { date: "2026-07-01", particulars: "Opening Balance Brought Forward", debit: 0, credit: 0 },
                { date: "2026-07-12", particulars: "Invoice Bill #M-8890", debit: 904747.00, credit: 0 },
                { date: "2026-07-28", particulars: "Remittance / Payment Received", debit: 0, credit: 555005.00 }
            ]
        }
    }
};

let currentCompany = 'parks';
let appState = loadInitialState();

function loadInitialState() {
    try {
        const saved = localStorage.getItem('sovereignCorporateLedger');
        if (!saved) {
            return structuredClone(defaultCorporateData);
        }
        const parsed = JSON.parse(saved);
        if (!parsed || typeof parsed !== 'object' || !parsed.companies) {
            return structuredClone(defaultCorporateData);
        }
        return {
            dealerCode: parsed.dealerCode || defaultCorporateData.dealerCode,
            companies: {
                parks: normalizeCompany(parsed.companies.parks, defaultCorporateData.companies.parks),
                ele: normalizeCompany(parsed.companies.ele, defaultCorporateData.companies.ele),
                myone: normalizeCompany(parsed.companies.myone, defaultCorporateData.companies.myone)
            }
        };
    } catch (_) {
        return structuredClone(defaultCorporateData);
    }
}

function normalizeCompany(rawComp, fallbackComp) {
    if (!rawComp || typeof rawComp !== 'object') {
        return structuredClone(fallbackComp);
    }
    return {
        name: typeof rawComp.name === 'string' && rawComp.name.trim() ? rawComp.name : fallbackComp.name,
        openingBalance: Number.isFinite(Number(rawComp.openingBalance)) ? Number(rawComp.openingBalance) : fallbackComp.openingBalance,
        transactions: Array.isArray(rawComp.transactions) ? rawComp.transactions : structuredClone(fallbackComp.transactions)
    };
}

function formatBDT(value) {
    const num = Number(value) || 0;
    return '৳ ' + num.toLocaleString('en-IN', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });
}

function escapeHtml(text) {
    return String(text ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

// কোম্পানি ট্যাব পরিবর্তনের ফাংশন
function switchCompany(compKey) {
    if (!appState.companies[compKey]) return;
    currentCompany = compKey;

    // ট্যাবের স্টাইল আপডেট
    ['parks', 'ele', 'myone'].forEach(key => {
        const btn = document.getElementById(`tab-${key}`);
        if (!btn) return;
        if (key === compKey) {
            btn.className = "px-4 py-2 text-xs font-bold rounded-lg transition bg-blue-600 text-white shadow";
        } else {
            btn.className = "px-4 py-2 text-xs font-bold rounded-lg transition bg-slate-900 text-slate-300 border border-slate-800 hover:bg-slate-800";
        }
    });

    renderPortal();
}

// নতুন এন্ট্রি যোগ করার ফাংশন (যাতে টেবিল এবং সামারি উভয় দিক একসাথে আপডেট হয়)
function addNewLedgerEntry() {
    const dateInput = document.getElementById('inpDate');
    const particularsInput = document.getElementById('inpParticulars');
    const typeInput = document.getElementById('inpType');
    const amountInput = document.getElementById('inpAmount');

    const date = (dateInput?.value || '').trim() || new Date().toISOString().split('T')[0];
    const particulars = (particularsInput?.value || '').trim();
    const type = typeInput?.value === 'credit' ? 'credit' : 'debit';
    const amount = parseFloat(amountInput?.value);

    if (!particulars || !Number.isFinite(amount) || amount <= 0) {
        alert("দয়া করে সঠিক বিবরণ এবং টাকার পরিমাণ লিখুন!");
        return;
    }

    const normalizedAmount = Number(amount.toFixed(2));
    const debit = type === 'debit' ? normalizedAmount : 0;
    const credit = type === 'credit' ? normalizedAmount : 0;

    // নির্দিষ্ট কোম্পানির ট্রানজ্যাকশন লিস্টে পুশ করা
    appState.companies[currentCompany].transactions.push({
        date: date,
        particulars: particulars,
        debit: debit,
        credit: credit
    });

    // লোকালস্টোরেজে সেভ এবং দুদিক সিংক করা
    saveAndSync();

    // ইনপুট ফিল্ড খালি করা
    if (particularsInput) particularsInput.value = '';
    if (amountInput) amountInput.value = '';
    alert("এন্ট্রি সফলভাবে পোস্ট হয়েছে এবং উভয় দিকে সিংক সম্পন্ন হয়েছে!");
}

// বেসলাইনে রিসেট করার ফাংশন
function resetLedgerToDefault() {
    if (confirm("আপনি কি সমস্ত ডাটা রিসেট করে অফিশিয়াল বেসলাইনে ফিরে যেতে চান?")) {
        appState = structuredClone(defaultCorporateData);
        saveAndSync();
        alert("সিস্টেম সফলভাবে রিসেট হয়েছে।");
    }
}

// লোকালস্টোরেজ সেভ ও রেন্ডার ট্রিগার
function saveAndSync() {
    localStorage.setItem('sovereignCorporateLedger', JSON.stringify(appState));
    renderPortal();
}

// মাস্টার রেন্ডার ইঞ্জিন (টেবিল ও সামারি দুদিকেই রানিং ব্যালেন্স আপডেট করে)
function renderPortal() {
    const compData = appState.companies[currentCompany];
    const activeCompanyEl = document.getElementById('activeCompanyName');
    if (activeCompanyEl) {
        activeCompanyEl.innerText = compData.name;
    }

    let runningBalance = Number(compData.openingBalance) || 0;
    let totalDebit = 0;
    let totalCredit = 0;

    let tableHTML = `
        <tr class="bg-slate-950/60 font-semibold">
            <td class="p-3">-</td>
            <td class="p-3 text-white">Opening Balance Brought Forward</td>
            <td class="p-3 text-right">-</td>
            <td class="p-3 text-right">-</td>
            <td class="p-3 text-right text-amber-400">${escapeHtml(formatBDT(runningBalance))}</td>
        </tr>
    `;

    compData.transactions.forEach(tx => {
        const txDebit = Number(tx.debit) || 0;
        const txCredit = Number(tx.credit) || 0;
        totalDebit += txDebit;
        totalCredit += txCredit;

        // ফর্মুলা: রানিং ব্যালেন্স = আগের ব্যালেন্স + ডেবিট - ক্রেডিট
        runningBalance = Number(((runningBalance + txDebit) - txCredit).toFixed(2));

        tableHTML += `
            <tr class="hover:bg-slate-950/40 transition">
                <td class="p-3 text-slate-400">${escapeHtml(tx.date)}</td>
                <td class="p-3 text-white font-medium">${escapeHtml(tx.particulars)}</td>
                <td class="p-3 text-right text-blue-400">${txDebit > 0 ? escapeHtml(formatBDT(txDebit)) : '-'}</td>
                <td class="p-3 text-right text-emerald-400">${txCredit > 0 ? escapeHtml(formatBDT(txCredit)) : '-'}</td>
                <td class="p-3 text-right font-semibold text-amber-300">${escapeHtml(formatBDT(runningBalance))}</td>
            </tr>
        `;
    });

    const tbody = document.getElementById('ledgerTableBody');
    if (tbody) {
        tbody.innerHTML = tableHTML;
    }

    // মাস্টার কম্বাইন্ড সামারি হিসাব (সব কোম্পানির ওপর ভিত্তি করে)
    let masterOpeningSum = 0;
    let masterDebitSum = 0;
    let masterCreditSum = 0;

    for (const key in appState.companies) {
        const c = appState.companies[key];
        masterOpeningSum += Number(c.openingBalance) || 0;
        (c.transactions || []).forEach(t => {
            masterDebitSum += Number(t.debit) || 0;
            masterCreditSum += Number(t.credit) || 0;
        });
    }

    const masterFinalBalance = Number(((masterOpeningSum + masterDebitSum) - masterCreditSum).toFixed(2));

    const masterOpeningEl = document.getElementById('masterOpening');
    const masterDebitEl = document.getElementById('masterDebit');
    const masterCreditEl = document.getElementById('masterCredit');
    const masterBalanceEl = document.getElementById('masterBalance');

    if (masterOpeningEl) masterOpeningEl.innerText = formatBDT(masterOpeningSum);
    if (masterDebitEl) masterDebitEl.innerText = formatBDT(masterDebitSum);
    if (masterCreditEl) masterCreditEl.innerText = formatBDT(masterCreditSum);
    if (masterBalanceEl) masterBalanceEl.innerText = formatBDT(masterFinalBalance);
}

// পেজ লোড হওয়ার সাথে সাথে রান হবে
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', renderPortal);
} else {
    renderPortal();
}
