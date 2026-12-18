package api

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"mime/multipart"
	"net/http"
	"time"

	"gamebox/src/server/assets"
	"gamebox/src/server/conversation"
	"gamebox/src/server/daytona"
	"gamebox/src/server/httpjson"
	"gamebox/src/server/ident"
	"gamebox/src/server/jstext"
	"gamebox/src/server/store"
)

func gameForm(w http.ResponseWriter, r *http.Request) (*multipart.Form, bool) {
	r.Body = http.MaxBytesReader(w, r.Body, 17<<18)
	if r.ParseMultipartForm(assets.MaxBytes) != nil {
		httpjson.Error(w, http.StatusBadRequest, "invalidAsset")
		return nil, false
	}
	return r.MultipartForm, true
}

func field(form *multipart.Form, name string) string {
	if values := form.Value[name]; len(values) > 0 {
		return values[0]
	}
	return ""
}

func parseAsset(files []*multipart.FileHeader) (assets.File, error) {
	if len(files) != 1 {
		return assets.File{}, assets.ErrInvalid
	}
	file, err := files[0].Open()
	if err != nil {
		return assets.File{}, err
	}
	defer file.Close()
	data, err := io.ReadAll(io.LimitReader(file, assets.MaxBytes+1))
	if err != nil {
		return assets.File{}, err
	}
	return assets.Parse(files[0].Filename, data)
}

func assetError(w http.ResponseWriter, r *http.Request, err error) {
	switch {
	case errors.Is(err, assets.ErrLarge):
		httpjson.Error(w, http.StatusRequestEntityTooLarge, err.Error())
	case errors.Is(err, assets.ErrInvalid), errors.Is(err, assets.ErrComplex):
		httpjson.Error(w, http.StatusBadRequest, err.Error())
	default:
		failed(w, r, "assetUploadFailed", err)
	}
}

func (a *App) createGame(w http.ResponseWriter, r *http.Request) {
	session, ok := mutationSession(w, r)
	if !ok {
		return
	}
	form, ok := gameForm(w, r)
	if !ok {
		return
	}
	defer form.RemoveAll()
	prompt := jstext.Trim(field(form, "prompt"))
	if prompt == "" {
		httpjson.Error(w, http.StatusBadRequest, "createFailed")
		return
	}
	if a.store == nil {
		failed(w, r, "Could not create game", errNoStore)
		return
	}
	ctx, orgID := r.Context(), session.OrgID
	projectID := field(form, "projectId")
	if projectID != "" {
		if !httpjson.IsGUID(projectID) {
			httpjson.Error(w, http.StatusNotFound, "projectUnavailable")
			return
		}
		visible, err := a.store.ProjectExists(ctx, orgID, projectID)
		if err != nil {
			failed(w, r, "Could not create game", err)
			return
		}
		if !visible {
			httpjson.Error(w, http.StatusNotFound, "projectUnavailable")
			return
		}
	}

	metadata := conversation.Object{"gameboxSentAt": conversation.NewObject(time.Now().UTC().Format("2006-01-02T15:04:05.000Z"))}
	switch mode := field(form, "mode"); mode {
	case "auto", "chat", "plan", "build":
		metadata["gameboxMode"] = conversation.NewObject(mode)
	}
	parts := []conversation.Object{{"type": conversation.NewObject("text"), "text": conversation.NewObject(prompt)}}
	if raw := field(form, "references"); raw != "" {
		var input []referenceInput
		if json.Unmarshal([]byte(raw), &input) != nil || input == nil {
			httpjson.Error(w, http.StatusBadRequest, "referenceUnavailable")
			return
		}
		refs, valid := parseReferences(input)
		if !valid {
			httpjson.Error(w, http.StatusBadRequest, "referenceUnavailable")
			return
		}
		attached, err := a.store.ReferenceContext(ctx, orgID, "", refs)
		if err != nil {
			httpjson.Error(w, http.StatusNotFound, "referenceUnavailable")
			return
		}
		if attached != nil {
			parts = append(parts, conversation.Object{"type": conversation.NewObject("text"), "text": conversation.NewObject(*attached)})
		}
		metadata["gameboxReferences"] = conversation.NewObject(refs)
	}

	game := store.NewGame{ID: ident.UUID(), OrgID: orgID, ProjectID: projectID, Title: jstext.Title(jstext.CollapseSpace(prompt))}
	if fileHeaders := form.File["asset"]; len(fileHeaders) != 0 || len(form.Value["asset"]) != 0 {
		file, err := parseAsset(fileHeaders)
		if err != nil {
			assetError(w, r, err)
			return
		}
		sandbox, err := a.daytona.SeedGame(ctx, game.ID)
		if err != nil {
			assetError(w, r, err)
			return
		}
		if err := a.daytona.SaveAsset(ctx, sandbox, file); err != nil {
			a.daytona.Discard(ctx, sandbox.ID)
			assetError(w, r, err)
			return
		}
		game.SandboxID = sandbox.ID
		metadata["gameboxAsset"] = conversation.NewObject(file.Path)
	}
	game.Opening = conversation.Message{ID: "msg_" + rand.Text()[:16], Role: "user", Parts: parts, Metadata: metadata}
	if err := a.store.CreateGame(ctx, game); err != nil {
		if game.SandboxID != "" {
			a.checkAttachment(ctx, orgID, game.ID, game.SandboxID)
		}
		if errors.Is(err, store.ErrProjectNotFound) {
			httpjson.Error(w, http.StatusNotFound, "projectUnavailable")
		} else {
			failed(w, r, "Could not create game", err)
		}
		return
	}
	httpjson.Write(w, http.StatusCreated, map[string]string{"id": game.ID})
}

func (a *App) checkAttachment(ctx context.Context, orgID, gameID, candidate string) (string, error) {
	lookup, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
	defer cancel()
	current, err := a.store.ConfirmSandbox(lookup, orgID, gameID)
	if errors.Is(err, store.ErrGameNotFound) || (err == nil && current != candidate) {
		a.daytona.Discard(ctx, candidate)
	} else if err != nil {
		slog.WarnContext(ctx, "Could not confirm sandbox attachment", "gameID", gameID, "sandboxID", candidate)
	}
	return current, err
}

func (a *App) uploadAsset(w http.ResponseWriter, r *http.Request) {
	session, ok := mutationSession(w, r)
	if !ok {
		return
	}
	id := r.PathValue("id")
	linked, ok := a.scopedSandbox(w, r, session.OrgID, id, "Could not read game")
	if !ok {
		return
	}
	form, ok := gameForm(w, r)
	if !ok {
		return
	}
	defer form.RemoveAll()
	file, err := parseAsset(form.File["asset"])
	if err != nil {
		assetError(w, r, err)
		return
	}
	ctx := r.Context()
	sandbox, err := a.sandboxForUpload(ctx, session.OrgID, id, linked)
	if err == nil {
		err = a.daytona.WithWriteLease(ctx, sandbox, func() error { return a.daytona.SaveAsset(ctx, sandbox, file) })
	}
	if err != nil {
		assetError(w, r, err)
		return
	}
	httpjson.Write(w, http.StatusOK, map[string]string{"path": file.Path})
}

func (a *App) sandboxForUpload(ctx context.Context, orgID, gameID, linked string) (daytona.Sandbox, error) {
	if linked != "" {
		return a.daytona.Running(ctx, linked)
	}
	sandbox, err := a.daytona.SeedGame(ctx, gameID)
	if err != nil {
		return sandbox, err
	}
	ok, err := a.store.LinkSandbox(ctx, orgID, gameID, sandbox.ID)
	if ok {
		return sandbox, nil
	}
	current, lookupErr := a.checkAttachment(ctx, orgID, gameID, sandbox.ID)
	if lookupErr != nil {
		return daytona.Sandbox{}, lookupErr
	}
	if current == sandbox.ID {
		return sandbox, nil
	}
	if current != "" {
		return a.daytona.Running(ctx, current)
	}
	if err == nil {
		err = errors.New("could not attach sandbox")
	}
	return daytona.Sandbox{}, err
}

func (a *App) deleteGame(w http.ResponseWriter, r *http.Request) {
	session, ok := mutationSession(w, r)
	if !ok {
		return
	}
	id := r.PathValue("id")
	sandbox, ok := a.scopedSandbox(w, r, session.OrgID, id, "Could not read game")
	if !ok {
		return
	}
	ctx := r.Context()
	a.trigger.EndSession(ctx, id)
	if err := a.daytona.DeleteGameSandboxes(ctx, id, sandbox); err != nil {
		failed(w, r, "Could not delete game", err)
		return
	}
	if err := a.store.DeleteGame(ctx, session.OrgID, id); err != nil {
		failed(w, r, "Could not delete game", err)
		return
	}
	cleanup, cancel := context.WithTimeout(context.WithoutCancel(ctx), 25*time.Second)
	defer cancel()
	if err := a.daytona.DeleteGameSandboxes(cleanup, id, ""); err != nil {
		slog.WarnContext(cleanup, "Could not sweep sandboxes after deleting game", "gameID", id)
	}
	w.WriteHeader(http.StatusNoContent)
}

func (a *App) scopedSandbox(w http.ResponseWriter, r *http.Request, orgID, id, failure string) (string, bool) {
	if orgID == "" || !httpjson.IsGUID(id) {
		httpjson.Error(w, http.StatusNotFound, "Game not found")
		return "", false
	}
	if a.store == nil {
		failed(w, r, failure, errNoStore)
		return "", false
	}
	sandbox, err := a.store.GameSandbox(r.Context(), orgID, id)
	if errors.Is(err, store.ErrGameNotFound) {
		httpjson.Error(w, http.StatusNotFound, "Game not found")
		return "", false
	}
	if err != nil {
		failed(w, r, failure, err)
		return "", false
	}
	return sandbox, true
}
