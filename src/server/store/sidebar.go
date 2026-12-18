package store

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"
)

func (s *Store) ChangeGameSidebar(ctx context.Context, orgID, userID, gameID, kind string, value bool, projectID *string) error {
	switch kind {
	case "pin", "unread":
		column := "pinned"
		if kind == "unread" {
			column = "unread"
		}
		tag, err := s.pool.Exec(ctx, `
			insert into game_preferences (game_id, user_id, `+column+`)
			select id, $3::text, $4::boolean from games where id = $1 and org_id = $2 for key share
			on conflict (game_id, user_id) do update set `+column+` = excluded.`+column,
			gameID, orgID, userID, value)
		if err == nil && tag.RowsAffected() == 0 {
			return ErrGameNotFound
		}
		return err
	case "archive":
		tag, err := s.pool.Exec(ctx, `
			update games set archived_at = case when $3 then coalesce(archived_at, now()) end, updated_at = now()
			where id = $1 and org_id = $2`, gameID, orgID, value)
		if err == nil && tag.RowsAffected() == 0 {
			return ErrGameNotFound
		}
		return err
	case "project":
		return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
			var visible bool
			if err := tx.QueryRow(ctx, "select exists(select 1 from games where id = $1 and org_id = $2)", gameID, orgID).Scan(&visible); err != nil {
				return err
			}
			if !visible {
				return ErrGameNotFound
			}
			if projectID != nil {
				if err := lockProject(ctx, tx, orgID, *projectID); err != nil {
					return err
				}
			}
			tag, err := tx.Exec(ctx, "update games set project_id = $3, updated_at = now() where id = $1 and org_id = $2", gameID, orgID, projectID)
			if err == nil && tag.RowsAffected() == 0 {
				return ErrGameNotFound
			}
			return err
		})
	default:
		return errors.New("unknown game sidebar change")
	}
}

func (s *Store) ChangeProjectSidebar(ctx context.Context, orgID, userID, projectID, kind string, value bool) error {
	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		if err := lockProject(ctx, tx, orgID, projectID); err != nil {
			return err
		}
		switch {
		case kind == "archive":
			_, err := tx.Exec(ctx, `update games set archived_at = now(), updated_at = now()
				where org_id = $1 and project_id = $2 and archived_at is null`, orgID, projectID)
			return err
		case value:
			_, err := tx.Exec(ctx, "insert into game_project_pins (project_id, user_id) values ($1, $2) on conflict do nothing", projectID, userID)
			return err
		default:
			_, err := tx.Exec(ctx, "delete from game_project_pins where project_id = $1 and user_id = $2", projectID, userID)
			return err
		}
	})
}

func lockProject(ctx context.Context, tx pgx.Tx, orgID, projectID string) error {
	var found int
	err := tx.QueryRow(ctx, "select 1 from game_projects where id = $1 and org_id = $2 for key share", projectID, orgID).Scan(&found)
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrProjectNotFound
	}
	return err
}
