-- HealthEquity HSA cash becomes a real account. Deposits, employer gifts, claims
-- and transfers to HSA Invest used to post to the Transfer sub-ledger "HSA"; the
-- whole history moves to payment_type "HealthEquity HSA" so the running balance
-- stays intact. The invested portion stays on HSA Invest.

INSERT INTO disciplan.accounts (id, label, account_type, institution, currency, display_order, is_active, owner, household_id)
VALUES ('healthequity_hsa', 'HealthEquity HSA', 'savings', 'HealthEquity', 'USD', 0, true, 'mark', 1)
ON CONFLICT (id) DO NOTHING;

UPDATE disciplan.transactions
SET payment_type = 'HealthEquity HSA', credit = ''
WHERE payment_type = 'Transfer' AND credit = 'HSA' AND owner = 'mark';
