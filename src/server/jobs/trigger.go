package jobs

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"
)

type Trigger struct {
	base   string
	key    string
	branch string
	client *http.Client
}

func FromEnv() Trigger {
	base := os.Getenv("TRIGGER_API_URL")
	if base == "" {
		base = "https://api.trigger.dev"
	}
	key := os.Getenv("TRIGGER_SECRET_KEY")
	if key == "" {
		key = os.Getenv("TRIGGER_ACCESS_TOKEN")
	}
	return Trigger{
		base: strings.TrimRight(base, "/"), key: key, branch: triggerBranch(),
		client: &http.Client{
			Timeout: 8 * time.Second,
			CheckRedirect: func(*http.Request, []*http.Request) error {
				return http.ErrUseLastResponse
			},
		},
	}
}

func triggerBranch() string {
	if branch, exists := os.LookupEnv("TRIGGER_PREVIEW_BRANCH"); exists {
		return branch
	}
	if branch, exists := os.LookupEnv("VERCEL_GIT_COMMIT_REF"); exists {
		return branch
	}
	branch := os.Getenv("TRIGGER_DEV_BRANCH")
	if branch == "default" {
		return ""
	}
	return branch
}

type triggerStatus int

func (status triggerStatus) Error() string {
	return fmt.Sprintf("Trigger API returned status %d", status)
}

type Session struct {
	ClosedAt     *string `json:"closedAt"`
	CurrentRunID string  `json:"currentRunId"`
}

func (t Trigger) Session(ctx context.Context, id string) (*Session, error) {
	var session Session
	err := t.request(ctx, http.MethodGet, "/api/v1/sessions/"+url.PathEscape(id), nil, &session)
	if errors.Is(err, triggerStatus(http.StatusNotFound)) {
		return nil, nil
	}
	return &session, err
}

func (t Trigger) EndSession(ctx context.Context, id string) {
	session, err := t.Session(ctx, id)
	if err != nil {
		slog.WarnContext(ctx, "Could not retrieve game session for deletion", "gameID", id)
		return
	}
	if session == nil {
		return
	}
	if session.CurrentRunID != "" {
		if err := t.request(ctx, http.MethodPost, "/api/v2/runs/"+url.PathEscape(session.CurrentRunID)+"/cancel", nil, nil); err != nil {
			slog.WarnContext(ctx, "Could not cancel game run for deletion", "gameID", id)
		}
	}
	if err := t.request(ctx, http.MethodPost, "/api/v1/sessions/"+url.PathEscape(id)+"/close",
		map[string]string{"reason": "game deleted"}, nil); err != nil {
		slog.WarnContext(ctx, "Could not close game session for deletion", "gameID", id)
	}
}

type Run struct {
	Status      string `json:"status"`
	IsCompleted *bool  `json:"isCompleted"`
}

func (t Trigger) Run(ctx context.Context, id string) (*Run, error) {
	var run Run
	err := t.request(ctx, http.MethodGet, "/api/v3/runs/"+url.PathEscape(id), nil, &run)
	if err == nil && (run.Status == "" || run.IsCompleted == nil) {
		return nil, errors.New("invalid Trigger run status")
	}
	return &run, err
}

type Record struct {
	Sequence int64
	Data     json.RawMessage
	Headers  [][]string
}

func (t Trigger) Records(ctx context.Context, id, direction string, after *int64) ([]Record, error) {
	path := "/realtime/v1/sessions/" + url.PathEscape(id) + "/" + direction + "/records"
	if after != nil {
		path += fmt.Sprintf("?afterEventId=%d", *after)
	}
	var result struct {
		Records []struct {
			Sequence *int64          `json:"seqNum"`
			Data     json.RawMessage `json:"data"`
			Headers  [][]string      `json:"headers"`
		} `json:"records"`
	}
	if err := t.request(ctx, http.MethodGet, path, nil, &result); err != nil {
		return nil, err
	}
	if result.Records == nil {
		return nil, errors.New("missing Trigger channel records")
	}
	records := make([]Record, 0, len(result.Records))
	for _, item := range result.Records {
		if item.Sequence == nil || *item.Sequence < 0 || *item.Sequence > maxSafeInteger {
			return nil, errors.New("invalid Trigger record sequence")
		}
		for _, header := range item.Headers {
			if len(header) != 2 {
				return nil, errors.New("invalid Trigger record header")
			}
		}
		records = append(records, Record{Sequence: *item.Sequence, Data: item.Data, Headers: item.Headers})
	}
	return records, nil
}

func (t Trigger) MintSession(ctx context.Context, id string) (string, error) {
	var body struct {
		Token string `json:"token"`
	}
	scope := map[string]any{"scopes": []string{"read:sessions:" + id, "write:sessions:" + id}, "expirationTime": "1h"}
	err := t.request(ctx, http.MethodPost, "/api/v1/auth/public-tokens", scope, &body)
	if err == nil && body.Token == "" {
		return "", errors.New("missing Trigger session token")
	}
	return body.Token, err
}

func (t Trigger) request(ctx context.Context, method, path string, payload any, result any) error {
	if t.key == "" {
		return errors.New("Trigger API credential is missing")
	}
	var body io.Reader
	if payload != nil {
		encoded, err := json.Marshal(payload)
		if err != nil {
			return err
		}
		body = bytes.NewReader(encoded)
	}
	req, err := http.NewRequestWithContext(ctx, method, t.base+path, body)
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+t.key)
	if t.branch != "" {
		req.Header.Set("x-trigger-branch", t.branch)
	}
	if payload != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	res, err := t.client.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode < 200 || res.StatusCode >= 300 {
		return triggerStatus(res.StatusCode)
	}
	if result == nil {
		return nil
	}
	return json.NewDecoder(io.LimitReader(res.Body, 64<<20)).Decode(result)
}
