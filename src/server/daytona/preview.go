package daytona

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"net/url"
	"strings"

	scripts "gamebox/src/libs/daytona"
)

const privateServer = `
if curl -fsS -o /dev/null --max-time 2 http://localhost:3000/__gamebox_preview_health 2>/dev/null; then
  printf 'reused'
  exit 0
fi

# Older sandboxes ran the stdlib server with this exact command.
pkill -f '^python3 -m http.server 3000 --directory ` + GameDir + `$' || true
nohup python3 -c '
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
class Preview(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()
    def send_head(self):
        del self.headers["If-Modified-Since"]
        if self.path == "/__gamebox_preview_health":
            self.send_response(200)
            self.end_headers()
            return None
        return super().send_head()
ThreadingHTTPServer(("0.0.0.0", 3000), partial(Preview, directory="` + GameDir + `")).serve_forever()
' </dev/null >> /tmp/game-server.log 2>&1 &
sleep 0.1
curl -fsS -o /dev/null --max-time 2 --retry 10 --retry-connrefused --retry-delay 1 http://localhost:3000/__gamebox_preview_health
`

const publicServer = `
if curl -fsS -o /dev/null --max-time 2 http://localhost:3001/healthz 2>/dev/null; then exit 0; fi
nohup python3 - '` + sandboxHome + `/.gamebox-versions/shared' 3001 > /tmp/gamebox-public-preview.log 2>&1 <<'GAMEBOX_PUBLIC_PY' &
` // The script is embedded in the Go route while the Worker keeps its own artifacts.

type Preview struct {
	URL      string    `json:"url"`
	Versions *Versions `json:"versions,omitempty"`
}

func (c Client) Preview(ctx context.Context, sandbox Sandbox) (Preview, error) {
	state := make(chan *Versions, 1)
	go func() {
		result, err := c.versions(ctx, sandbox, "status")
		if err != nil {
			slog.WarnContext(ctx, "Could not read game versions", "sandboxID", sandbox.ID)
		}
		if result.Status == "ok" && err == nil {
			state <- result.Versions
			return
		}
		state <- nil
	}()

	link, err := c.previewLink(ctx, sandbox, "3000", privateServer)
	if err != nil {
		return Preview{}, err
	}
	versions := <-state
	if versions != nil {
		query := link.Query()
		query.Set("revision", versions.Revision)
		link.RawQuery = query.Encode()
	}
	return Preview{URL: link.String(), Versions: versions}, nil
}

type PublishedPreview struct {
	Status string `json:"status"`
	URL    string `json:"url,omitempty"`
}

func (c Client) PublishedPreview(ctx context.Context, id, shareID string) PublishedPreview {
	if !IsShareID(shareID) {
		return PublishedPreview{}
	}
	sandbox, err := c.Running(ctx, id)
	if err != nil {
		slog.WarnContext(ctx, "Could not access the sandbox for public play")
		return PublishedPreview{}
	}
	result, err := c.versions(ctx, sandbox, "public", shareID)
	if err != nil {
		slog.WarnContext(ctx, "Could not verify the published game")
		return PublishedPreview{}
	}
	if result.Status != "ok" {
		return PublishedPreview{}
	}
	command := publicServer + scripts.PublicGame + `
GAMEBOX_PUBLIC_PY
curl -fsS -o /dev/null --max-time 2 --retry 10 --retry-connrefused --retry-delay 1 http://localhost:3001/healthz
`
	link, err := c.previewLink(ctx, sandbox, "3001", command)
	if err != nil {
		slog.WarnContext(ctx, "Could not prepare the published game")
		return PublishedPreview{Status: "unavailable"}
	}
	return PublishedPreview{Status: "ready", URL: link.ResolveReference(&url.URL{Path: "/" + shareID + "/"}).String()}
}

func (c Client) previewLink(ctx context.Context, sandbox Sandbox, port, command string) (*url.URL, error) {
	type signature struct {
		URL *url.URL
		Err error
	}
	link := make(chan signature, 1)
	go func() {
		address, err := c.signPreview(ctx, sandbox.ID, port)
		link <- signature{address, err}
	}()
	reply, err := c.Exec(ctx, sandbox, command, 30)
	if err != nil {
		return nil, err
	}
	signed := <-link
	if signed.Err != nil && strings.TrimSpace(reply) != "reused" {
		return c.signPreview(ctx, sandbox.ID, port)
	}
	return signed.URL, signed.Err
}

func (c Client) signPreview(ctx context.Context, sandboxID, port string) (*url.URL, error) {
	var reply struct {
		URL string `json:"url"`
	}
	endpoint := "/sandbox/" + url.PathEscape(sandboxID) + "/ports/" + port + "/signed-preview-url?expiresInSeconds=3600"
	if err := c.apiRequest(ctx, http.MethodGet, endpoint, nil, &reply); err != nil {
		return nil, err
	}
	address, err := url.Parse(reply.URL)
	if err != nil || address.Scheme != "https" || address.Hostname() == "" || address.User != nil {
		return nil, errors.New("invalid signed preview URL")
	}
	return address, nil
}
