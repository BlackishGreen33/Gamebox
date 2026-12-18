package daytona

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"mime/multipart"
	"net/http"
	"net/url"
	"os"
	"path"
	"strings"
	"time"
)

const sandboxHome = "/home/daytona"
const GameDir = sandboxHome + "/game"

type Client struct {
	api, key, target, snapshot string
	http                       *http.Client
}

func FromEnv() Client {
	base := os.Getenv("DAYTONA_API_URL")
	if base == "" {
		base = "https://app.daytona.io/api"
	}
	return Client{
		api: strings.TrimRight(base, "/"), key: os.Getenv("DAYTONA_API_KEY"),
		target: os.Getenv("DAYTONA_TARGET"), snapshot: strings.TrimSpace(os.Getenv("DAYTONA_BLENDER_SNAPSHOT")),
		http: &http.Client{Timeout: 60 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error {
			return http.ErrUseLastResponse
		}},
	}
}

type Sandbox struct {
	ID      string            `json:"id"`
	State   string            `json:"state"`
	Toolbox string            `json:"toolboxProxyUrl"`
	Labels  map[string]string `json:"labels"`
}

type replyStatus int

func (s replyStatus) Error() string { return fmt.Sprintf("Daytona returned HTTP %d", s) }

func (c Client) Create(ctx context.Context, gameID string) (Sandbox, error) {
	ctx, cancel := context.WithTimeout(ctx, 60*time.Second)
	defer cancel()
	input := struct {
		Snapshot string            `json:"snapshot,omitempty"`
		Target   string            `json:"target,omitempty"`
		Labels   map[string]string `json:"labels"`
		Env      map[string]string `json:"env"`
	}{Snapshot: c.snapshot, Target: c.target, Labels: map[string]string{"gameId": gameID, "code-toolbox-language": "python"}, Env: map[string]string{}}
	var sandbox Sandbox
	if err := c.apiRequest(ctx, http.MethodPost, "/sandbox", input, &sandbox); err != nil {
		return sandbox, err
	}
	if sandbox.ID == "" {
		return sandbox, errors.New("Daytona did not return a sandbox ID")
	}
	ready, err := c.waitStarted(ctx, sandbox)
	if err != nil {
		c.Discard(ctx, sandbox.ID)
	}
	return ready, err
}

func (c Client) get(ctx context.Context, id string) (Sandbox, error) {
	var sandbox Sandbox
	err := c.apiRequest(ctx, http.MethodGet, "/sandbox/"+url.PathEscape(id), nil, &sandbox)
	if err == nil && sandbox.ID == "" {
		err = errors.New("Daytona did not return a sandbox ID")
	}
	return sandbox, err
}

func (c Client) Running(ctx context.Context, id string) (Sandbox, error) {
	ctx, cancel := context.WithTimeout(ctx, 60*time.Second)
	defer cancel()
	sandbox, err := c.get(ctx, id)
	if err != nil {
		return sandbox, err
	}
	switch sandbox.State {
	case "started", "starting", "restoring", "creating", "pending_build", "pulling_snapshot":
	default:
		err = c.apiRequest(ctx, http.MethodPost, "/sandbox/"+url.PathEscape(id)+"/start", nil, nil)
		if err != nil {
			return sandbox, err
		}
	}
	return c.waitStarted(ctx, sandbox)
}

func (c Client) waitStarted(ctx context.Context, sandbox Sandbox) (Sandbox, error) {
	poll := time.NewTicker(500 * time.Millisecond)
	defer poll.Stop()
	for {
		switch sandbox.State {
		case "started":
			if sandbox.Toolbox == "" {
				var proxy struct {
					URL string `json:"url"`
				}
				if err := c.apiRequest(ctx, http.MethodGet, "/sandbox/"+url.PathEscape(sandbox.ID)+"/toolbox-proxy-url", nil, &proxy); err != nil {
					return Sandbox{}, err
				}
				sandbox.Toolbox = proxy.URL
			}
			return sandbox, nil
		case "error", "build_failed", "destroyed", "destroying":
			return Sandbox{}, fmt.Errorf("sandbox cannot start in state %s", sandbox.State)
		}
		select {
		case <-ctx.Done():
			return Sandbox{}, ctx.Err()
		case <-poll.C:
			var err error
			sandbox, err = c.get(ctx, sandbox.ID)
			if err != nil {
				return Sandbox{}, err
			}
		}
	}
}

func (c Client) Discard(ctx context.Context, id string) {
	cleanup, cancel := context.WithTimeout(context.WithoutCancel(ctx), 25*time.Second)
	defer cancel()
	if err := c.remove(cleanup, id); err != nil {
		slog.WarnContext(cleanup, "Could not discard unlinked sandbox", "sandboxID", id)
	}
}

func (c Client) remove(ctx context.Context, id string) error {
	err := c.apiRequest(ctx, http.MethodDelete, "/sandbox/"+url.PathEscape(id), nil, nil)
	if errors.Is(err, replyStatus(http.StatusNotFound)) {
		return nil
	}
	return err
}

func (c Client) DeleteGameSandboxes(ctx context.Context, gameID, linked string) error {
	labels, _ := json.Marshal(map[string]string{"gameId": gameID})
	query := url.Values{"labels": {string(labels)}}
	found := make(map[string]Sandbox)
	for {
		var page struct {
			Items []Sandbox `json:"items"`
			Next  string    `json:"nextCursor"`
		}
		if err := c.apiRequest(ctx, http.MethodGet, "/sandbox?"+query.Encode(), nil, &page); err != nil {
			return err
		}
		if page.Items == nil {
			return errors.New("missing Daytona sandbox listing")
		}
		for _, sandbox := range page.Items {
			if sandbox.ID != "" && (sandbox.ID == linked || sandbox.Labels["gameId"] == gameID) {
				found[sandbox.ID] = sandbox
			}
		}
		if page.Next == "" {
			break
		}
		if page.Next == query.Get("cursor") {
			return errors.New("Daytona sandbox pagination did not advance")
		}
		query.Set("cursor", page.Next)
	}
	if _, ok := found[linked]; linked != "" && !ok {
		found[linked] = Sandbox{ID: linked}
	}
	var failures []error
	for id, sandbox := range found {
		if sandbox.State == "destroyed" || sandbox.State == "destroying" {
			continue
		}
		if err := c.remove(ctx, id); err != nil {
			failures = append(failures, err)
		}
	}
	return errors.Join(failures...)
}

func (c Client) CreateFolder(ctx context.Context, sandbox Sandbox, folder string) error {
	suffix := "/files/folder?" + url.Values{"path": {folder}, "mode": {"755"}}.Encode()
	return c.send(ctx, http.MethodPost, toolboxURL(sandbox)+suffix, "", nil, nil)
}

func (c Client) Upload(ctx context.Context, sandbox Sandbox, files map[string][]byte) error {
	var body bytes.Buffer
	form := multipart.NewWriter(&body)
	index := 0
	for destination, content := range files {
		if err := form.WriteField(fmt.Sprintf("files[%d].path", index), destination); err != nil {
			return err
		}
		part, err := form.CreateFormFile(fmt.Sprintf("files[%d].file", index), path.Base(destination))
		if err != nil {
			return err
		}
		if _, err := part.Write(content); err != nil {
			return err
		}
		index++
	}
	if err := form.Close(); err != nil {
		return err
	}
	return c.send(ctx, http.MethodPost, toolboxURL(sandbox)+"/files/bulk-upload", form.FormDataContentType(), &body, nil)
}

func (c Client) Exec(ctx context.Context, sandbox Sandbox, command string, timeout int) (string, error) {
	var response struct {
		Result   string `json:"result"`
		ExitCode *int   `json:"exitCode"`
		Code     *int   `json:"code"`
	}
	err := c.jsonRequest(ctx, http.MethodPost, toolboxURL(sandbox)+"/process/execute",
		map[string]any{"command": command, "timeout": timeout}, &response)
	if err != nil {
		return "", err
	}
	exit := response.ExitCode
	if exit == nil {
		exit = response.Code
	}
	if exit == nil || *exit != 0 {
		return "", errors.New("sandbox command failed")
	}
	return response.Result, nil
}

func toolboxURL(sandbox Sandbox) string {
	return strings.TrimRight(sandbox.Toolbox, "/") + "/" + url.PathEscape(sandbox.ID)
}

func (c Client) apiRequest(ctx context.Context, method, suffix string, payload, result any) error {
	return c.jsonRequest(ctx, method, c.api+suffix, payload, result)
}

func (c Client) jsonRequest(ctx context.Context, method, target string, payload, result any) error {
	if payload == nil {
		return c.send(ctx, method, target, "", nil, result)
	}
	body, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	return c.send(ctx, method, target, "application/json", bytes.NewReader(body), result)
}

func (c Client) send(ctx context.Context, method, target, contentType string, body io.Reader, result any) error {
	destination, err := url.Parse(target)
	if err != nil || destination.Host == "" || destination.User != nil ||
		(destination.Scheme != "https" && !(destination.Scheme == "http" && destination.Hostname() == "127.0.0.1")) {
		return errors.New("invalid Daytona endpoint")
	}
	if c.key == "" {
		return errors.New("Daytona credential is missing")
	}
	req, err := http.NewRequestWithContext(ctx, method, target, body)
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+c.key)
	if contentType != "" {
		req.Header.Set("Content-Type", contentType)
	}
	res, err := c.http.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode < 200 || res.StatusCode >= 300 {
		return replyStatus(res.StatusCode)
	}
	if result == nil {
		io.Copy(io.Discard, io.LimitReader(res.Body, 1<<20))
		return nil
	}
	return json.NewDecoder(io.LimitReader(res.Body, 8<<20)).Decode(result)
}
