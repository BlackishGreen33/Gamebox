package store

import (
	"context"
	"errors"

	"gamebox/src/server/conversation"

	"github.com/jackc/pgx/v5"
)

type SidebarGame struct {
	ID        string  `json:"id"`
	Title     string  `json:"title"`
	ProjectID *string `json:"projectId"`
	Archived  bool    `json:"archived"`
	Pinned    bool    `json:"pinned"`
	Unread    bool    `json:"unread"`
}

type SidebarProject struct {
	ID     string `json:"id"`
	Title  string `json:"title"`
	Pinned bool   `json:"pinned"`
}

type Workspace struct {
	Games    []SidebarGame    `json:"games"`
	Projects []SidebarProject `json:"projects"`
}

func (s *Store) Workspace(ctx context.Context, orgID, userID string) (Workspace, error) {
	batch := &pgx.Batch{}
	batch.Queue(`select g.id, g.title, g.project_id, g.archived_at is not null,
		coalesce(p.pinned, false), coalesce(p.unread, false)
		from games g left join game_preferences p on p.game_id = g.id and p.user_id = $2
		where g.org_id = $1 order by g.created_at desc`, orgID, userID)
	batch.Queue(`select p.id, p.title, pin.project_id is not null
		from game_projects p left join game_project_pins pin on pin.project_id = p.id and pin.user_id = $2
		where p.org_id = $1 order by p.title, p.id`, orgID, userID)

	workspace := Workspace{Games: []SidebarGame{}, Projects: []SidebarProject{}}
	results := s.pool.SendBatch(ctx, batch)
	defer results.Close()
	games, err := results.Query()
	if err != nil {
		return workspace, err
	}
	workspace.Games, err = pgx.AppendRows(workspace.Games, games, pgx.RowToStructByPos[SidebarGame])
	if err != nil {
		return workspace, err
	}
	projects, err := results.Query()
	if err != nil {
		return workspace, err
	}
	workspace.Projects, err = pgx.AppendRows(workspace.Projects, projects, pgx.RowToStructByPos[SidebarProject])
	if err != nil {
		return workspace, err
	}
	return workspace, results.Close()
}

type GamePage struct {
	ID           string                 `json:"id"`
	Title        string                 `json:"title"`
	ForkedFromID *string                `json:"forkedFromId"`
	HasPreview   bool                   `json:"hasPreview"`
	Messages     []conversation.Message `json:"messages"`
}

func (s *Store) GamePage(ctx context.Context, orgID, id string) (GamePage, error) {
	var game GamePage
	err := s.pool.QueryRow(ctx, `select id, title, forked_from_id, sandbox_id is not null, messages
		from games where id = $1 and org_id = $2`, id, orgID).
		Scan(&game.ID, &game.Title, &game.ForkedFromID, &game.HasPreview, &game.Messages)
	if errors.Is(err, pgx.ErrNoRows) {
		return game, ErrGameNotFound
	}
	return game, err
}

func (s *Store) OrganizeProject(ctx context.Context, orgID, id, kind, title string) error {
	if kind == "create" {
		_, err := s.pool.Exec(ctx, "insert into game_projects (org_id, title) values ($1, $2)", orgID, title)
		return err
	}
	query := "delete from game_projects where id = $1 and org_id = $2"
	args := []any{id, orgID}
	if kind == "rename" {
		query = "update game_projects set title = $3 where id = $1 and org_id = $2"
		args = append(args, title)
	}
	tag, err := s.pool.Exec(ctx, query, args...)
	if err == nil && tag.RowsAffected() == 0 {
		return ErrProjectNotFound
	}
	return err
}

func (s *Store) RenameGame(ctx context.Context, orgID, id, title string) (bool, error) {
	var visible, changed bool
	err := s.pool.QueryRow(ctx, `with target as (select id from games where id = $1 and org_id = $2),
		renamed as (update games set title = $3, updated_at = now()
		where id = $1 and org_id = $2 and $3 <> '' and title <> $3 returning 1)
		select exists(select 1 from target), exists(select 1 from renamed)`, id, orgID, title).Scan(&visible, &changed)
	if err == nil && !visible {
		return false, ErrGameNotFound
	}
	return changed, err
}
