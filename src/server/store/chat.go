package store

import (
	"context"
	"errors"

	"gamebox/src/server/conversation"

	"github.com/jackc/pgx/v5"
)

type Chat struct {
	Messages   []conversation.Message
	Access     string
	LastEvent  *string
	HasPreview bool
}

func (s *Store) Chat(ctx context.Context, orgID, id string) (Chat, error) {
	var chat Chat
	err := s.pool.QueryRow(ctx, `select messages, coalesce(chat_access_token, ''), chat_last_event_id,
		coalesce(sandbox_id, '') <> '' from games where id = $1 and org_id = $2`, id, orgID).
		Scan(&chat.Messages, &chat.Access, &chat.LastEvent, &chat.HasPreview)
	if errors.Is(err, pgx.ErrNoRows) {
		return chat, ErrGameNotFound
	}
	return chat, err
}
