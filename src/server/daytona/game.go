package daytona

import (
	"context"
	"encoding/json"
	"errors"
	"io/fs"
	"log/slog"
	"path"
	"strings"
	"time"

	scripts "gamebox/src/libs/daytona"
	"gamebox/src/libs/games"
	"gamebox/src/server/assets"
	"gamebox/src/server/ident"
)

func (c Client) SeedGame(ctx context.Context, gameID string) (Sandbox, error) {
	sandbox, err := c.Create(ctx, gameID)
	if err != nil {
		return Sandbox{}, err
	}
	files := make(map[string][]byte)
	err = fs.WalkDir(games.Runtime, "runtime", func(name string, entry fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		destination := path.Join(GameDir, strings.TrimPrefix(name, "runtime"))
		if entry.IsDir() {
			return c.CreateFolder(ctx, sandbox, destination)
		}
		files[destination], err = games.Runtime.ReadFile(name)
		return err
	})
	if err == nil {
		err = c.Upload(ctx, sandbox, files)
	}
	if err != nil {
		c.Discard(ctx, sandbox.ID)
		return Sandbox{}, err
	}
	return sandbox, nil
}

func (c Client) SaveAsset(ctx context.Context, sandbox Sandbox, file assets.File) error {
	if _, err := c.Exec(ctx, sandbox, "mkdir -p '"+GameDir+"/assets'", 15); err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(ctx, 45*time.Second)
	defer cancel()
	return c.Upload(ctx, sandbox, map[string][]byte{path.Join(GameDir, file.Path): file.Bytes})
}

type VersionResult struct {
	Status   string          `json:"status"`
	Versions json.RawMessage `json:"versions,omitempty"`
}

func (c Client) versions(ctx context.Context, sandbox Sandbox, args ...string) (VersionResult, error) {
	var result VersionResult
	command := "python3 - '" + GameDir + "' " + strings.Join(args, " ") + " <<'GAMEBOX_VERSIONS_PY'\n" +
		scripts.Versions + "\nGAMEBOX_VERSIONS_PY"
	value, err := c.Exec(ctx, sandbox, command, 40)
	if err != nil {
		return result, err
	}
	if err := json.Unmarshal([]byte(value), &result); err != nil {
		return result, err
	}
	switch result.Status {
	case "ok", "stale", "busy", "unavailable":
		return result, nil
	default:
		return result, errors.New("invalid game version status")
	}
}

func (c Client) WithWriteLease(ctx context.Context, sandbox Sandbox, work func() error) error {
	id := ident.UUID()
	result, err := c.versions(ctx, sandbox, "claim-write", id)
	if err != nil {
		return err
	}
	if result.Status != "ok" {
		return errors.New("game write lease unavailable")
	}
	defer func() {
		cleanup, cancel := context.WithTimeout(context.WithoutCancel(ctx), 10*time.Second)
		defer cancel()
		if _, err := c.versions(cleanup, sandbox, "release-write", id); err != nil {
			slog.WarnContext(cleanup, "Could not release game write lease", "sandboxID", sandbox.ID)
		}
	}()
	return work()
}
