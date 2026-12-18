package store

import (
	"context"
	"errors"

	"gamebox/src/server/conversation"

	"github.com/jackc/pgx/v5"
)

var ErrShareNotFound = errors.New("Share not found")

func (s *Store) ResolveReference(ctx context.Context, orgID string, ref conversation.Reference) (string, error) {
	history, err := readHistory(s.pool.QueryRow(ctx, `select title, case when $3 then messages else '[]'::jsonb end
		from games where id = $1 and org_id = $2`, ref.GameID, orgID, ref.MessageID != ""))
	if err != nil {
		return "", err
	}
	_, err = conversation.Through(history.Messages, ref.MessageID)
	return history.Title, err
}

func (s *Store) ReferenceContext(ctx context.Context, orgID, gameID string, refs []conversation.Reference) (*string, error) {
	if gameID != "" {
		var available bool
		err := s.pool.QueryRow(ctx, "select exists(select 1 from games where id = $1 and org_id = $2)", gameID, orgID).Scan(&available)
		if err != nil {
			return nil, err
		}
		if !available {
			return nil, ErrGameNotFound
		}
	}
	if len(refs) == 0 {
		return nil, nil
	}
	ids := make([]string, 0, len(refs))
	for _, ref := range refs {
		ids = append(ids, ref.GameID)
	}
	rows, err := s.pool.Query(ctx, "select id, title, messages from games where org_id = $1 and id = any($2::uuid[])", orgID, ids)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	sources := make(map[string]conversation.History, len(ids))
	for rows.Next() {
		var id string
		var history conversation.History
		if err := rows.Scan(&id, &history.Title, &history.Messages); err != nil {
			return nil, err
		}
		sources[id] = history
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return conversation.Context(refs, sources)
}

func (s *Store) Fork(ctx context.Context, orgID, title string, ref conversation.Reference) (string, error) {
	var id string
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		source, err := readHistory(tx.QueryRow(ctx, `select title, messages from games
			where id = $1 and org_id = $2 for key share`, ref.GameID, orgID))
		if err != nil {
			return err
		}
		prefix, err := conversation.Through(source.Messages, ref.MessageID)
		if err != nil {
			return err
		}
		messages := string(conversation.NewObject(conversation.Fork(prefix)))
		return tx.QueryRow(ctx, `insert into games (org_id, title, project_id, forked_from_id, messages)
			select org_id, $3, project_id, id, $4::jsonb from games where id = $1 and org_id = $2 returning id`,
			ref.GameID, orgID, title, messages).Scan(&id)
	})
	return id, err
}

func (s *Store) ConversationShare(ctx context.Context, orgID, gameID string) (*string, error) {
	var id *string
	err := s.pool.QueryRow(ctx, `select s.id from games g left join game_shares s on g.id = s.game_id
		where g.id = $1 and g.org_id = $2`, gameID, orgID).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrGameNotFound
	}
	return id, err
}

func (s *Store) ShareConversation(ctx context.Context, orgID, gameID string) (string, error) {
	var id string
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		history, err := readHistory(tx.QueryRow(ctx, `select title, messages from games
			where id = $1 and org_id = $2 for key share`, gameID, orgID))
		if err != nil {
			return err
		}
		transcript := conversation.Transcript(history.Messages)
		if len(transcript) == 0 {
			return conversation.ErrEmpty
		}
		return tx.QueryRow(ctx, `insert into game_shares (game_id, title, transcript) values ($1, $2, $3::jsonb)
			on conflict (game_id) do update set game_id = excluded.game_id returning id`,
			gameID, history.Title, string(conversation.NewObject(transcript))).Scan(&id)
	})
	return id, err
}

func (s *Store) RevokeConversationShare(ctx context.Context, orgID, gameID string) error {
	var visible bool
	err := s.pool.QueryRow(ctx, `with target as (select id from games where id = $1 and org_id = $2),
		revoked as (delete from game_shares using target where game_id = target.id)
		select exists(select 1 from target)`, gameID, orgID).Scan(&visible)
	if err == nil && !visible {
		return ErrGameNotFound
	}
	return err
}

type SharedConversation struct {
	Title      string              `json:"title"`
	Transcript []conversation.Line `json:"transcript"`
}

func (s *Store) SharedConversation(ctx context.Context, id string) (SharedConversation, error) {
	var share SharedConversation
	err := s.pool.QueryRow(ctx, "select title, transcript from game_shares where id = $1", id).
		Scan(&share.Title, &share.Transcript)
	if errors.Is(err, pgx.ErrNoRows) {
		return share, ErrShareNotFound
	}
	return share, err
}

func readHistory(row pgx.Row) (conversation.History, error) {
	var history conversation.History
	err := row.Scan(&history.Title, &history.Messages)
	if errors.Is(err, pgx.ErrNoRows) {
		return history, ErrGameNotFound
	}
	return history, err
}
