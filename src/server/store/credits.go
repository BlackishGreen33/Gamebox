package store

import (
	"context"
	"errors"
	"math/big"
)

const Dollar = int64(1_000_000_000)

func (s *Store) CreditBalance(ctx context.Context, orgID string) (*big.Int, error) {
	balance := big.NewInt(Dollar)
	if orgID == "" {
		return balance, nil
	}
	var sum string
	if err := s.pool.QueryRow(ctx, "select coalesce(sum(amount), 0)::text from credit_ledger where org_id = $1", orgID).Scan(&sum); err != nil {
		return nil, err
	}
	total, ok := new(big.Int).SetString(sum, 10)
	if !ok {
		return nil, errors.New("credit ledger sum is not an integer")
	}
	return balance.Add(balance, total), nil
}

func (s *Store) GrantCredits(ctx context.Context, orgID string, keys []string, amount int64) error {
	if len(keys) == 0 {
		return nil
	}
	_, err := s.pool.Exec(ctx, `insert into credit_ledger (org_id, entry_key, amount)
		select $1::text, entry, $3::bigint from unnest($2::text[]) as entry
		on conflict (org_id, entry_key) do nothing`, orgID, keys, amount)
	return err
}

func (s *Store) GameExists(ctx context.Context, orgID, id string) (bool, error) {
	var exists bool
	err := s.pool.QueryRow(ctx, "select exists(select 1 from games where id = $1 and org_id = $2)", id, orgID).Scan(&exists)
	return exists, err
}
