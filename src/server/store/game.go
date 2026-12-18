package store

import (
	"context"
	"errors"

	"gamebox/src/server/conversation"

	"github.com/jackc/pgx/v5"
)

type NewGame struct {
	ID, OrgID, Title, ProjectID, SandboxID string
	Opening                                conversation.Message
}

func (s *Store) ProjectExists(ctx context.Context, orgID, id string) (bool, error) {
	var visible bool
	err := s.pool.QueryRow(ctx, "select exists(select 1 from game_projects where id = $1 and org_id = $2)", id, orgID).Scan(&visible)
	return visible, err
}

func (s *Store) CreateGame(ctx context.Context, game NewGame) error {
	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		if err := lockGameAttachment(ctx, tx, game.ID); err != nil {
			return err
		}
		if game.ProjectID != "" {
			if err := lockProject(ctx, tx, game.OrgID, game.ProjectID); err != nil {
				return err
			}
		}
		_, err := tx.Exec(ctx, `insert into games (id, org_id, title, project_id, sandbox_id, messages)
			values ($1, $2, $3, nullif($4, '')::uuid, nullif($5, ''), $6::jsonb)`,
			game.ID, game.OrgID, game.Title, game.ProjectID, game.SandboxID,
			string(conversation.NewObject([]conversation.Message{game.Opening})))
		return err
	})
}

func (s *Store) GameSandbox(ctx context.Context, orgID, id string) (string, error) {
	var sandbox string
	err := s.pool.QueryRow(ctx, "select coalesce(sandbox_id, '') from games where id = $1 and org_id = $2", id, orgID).Scan(&sandbox)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", ErrGameNotFound
	}
	return sandbox, err
}

func (s *Store) PublishedGameSandbox(ctx context.Context, id string) (string, error) {
	var sandbox string
	err := s.pool.QueryRow(ctx, "select coalesce(sandbox_id, '') from games where id = $1", id).Scan(&sandbox)
	return sandbox, err
}

func (s *Store) LinkSandbox(ctx context.Context, orgID, gameID, sandboxID string) (bool, error) {
	var linked bool
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		if err := lockGameAttachment(ctx, tx, gameID); err != nil {
			return err
		}
		result, err := tx.Exec(ctx, `update games set sandbox_id = $3, updated_at = now()
			where id = $1 and org_id = $2 and sandbox_id is null`, gameID, orgID, sandboxID)
		linked = err == nil && result.RowsAffected() > 0
		return err
	})
	return linked && err == nil, err
}

func (s *Store) ConfirmSandbox(ctx context.Context, orgID, id string) (string, error) {
	var linked string
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		// Wait for a possibly committed create or link before judging whether its sandbox is orphaned.
		if err := lockGameAttachment(ctx, tx, id); err != nil {
			return err
		}
		err := tx.QueryRow(ctx, "select coalesce(sandbox_id, '') from games where id = $1 and org_id = $2", id, orgID).Scan(&linked)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrGameNotFound
		}
		return err
	})
	return linked, err
}

func lockGameAttachment(ctx context.Context, tx pgx.Tx, id string) error {
	_, err := tx.Exec(ctx, "select pg_advisory_xact_lock(hashtextextended(lower($1::text), 0))", id)
	return err
}

func (s *Store) DeleteGame(ctx context.Context, orgID, id string) error {
	_, err := s.pool.Exec(ctx, "delete from games where id = $1 and org_id = $2", id, orgID)
	return err
}
