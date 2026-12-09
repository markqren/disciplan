-- HealthEquity FSA becomes a real account. Payslip FSA deposits used to post to
-- the Transfer sub-ledger "FSA 2026"; they now post to payment_type
-- "HealthEquity FSA", so the balance shows under Cash & Equivalents instead of
-- Credits & Transfers. The older "FSA" sub-ledger (2021-2025 plans) is left as is.

INSERT INTO disciplan.accounts (id, label, account_type, institution, currency, display_order, is_active, owner, household_id)
VALUES ('healthequity_fsa', 'HealthEquity FSA', 'savings', 'HealthEquity', 'USD', 0, true, 'mark', 1)
ON CONFLICT (id) DO NOTHING;

UPDATE disciplan.transactions
SET payment_type = 'HealthEquity FSA', credit = ''
WHERE payment_type = 'Transfer' AND credit = 'FSA 2026' AND owner = 'mark';
