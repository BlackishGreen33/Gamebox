package jobs

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strconv"
	"sync/atomic"
	"testing"

	"gamebox/src/server/conversation"
	"gamebox/src/server/store"
)

func TestRecoverLimitedTurn(t *testing.T) {
	type event struct {
		Seq     int        `json:"seqNum"`
		Data    string     `json:"data,omitempty"`
		Headers [][]string `json:"headers,omitempty"`
	}
	finish := event{Seq: 8, Data: `{"type":"finish","finishReason":"length"}`}
	complete := event{Seq: 9, Headers: [][]string{{"trigger-control", "turn-complete"}}}
	for _, test := range []struct {
		name, saved, phase string
		output             []event
	}{
		{"persisted", "turnLimited", "turnLimited", nil},
		{"legacy", "idle", "turnLimited", []event{finish, complete}},
		{"missing saved boundary", "idle", "idle", []event{finish, {Seq: 10, Headers: complete.Headers}}},
		{"different turn", "idle", "idle", []event{complete, {Seq: 10, Data: finish.Data}, {Seq: 11, Headers: complete.Headers}}},
		{"successful", "idle", "idle", []event{{Seq: 8, Data: `{"type":"finish","finishReason":"stop"}`}, complete}},
		{"stopped", "stopped", "stopped", []event{finish, complete}},
	} {
		t.Run(test.name, func(t *testing.T) {
			var outRequests atomic.Int32
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				switch r.URL.Path {
				case "/api/v1/sessions/game":
					io.WriteString(w, `{"closedAt":null}`)
				case "/realtime/v1/sessions/game/in/records":
					io.WriteString(w, `{"records":[]}`)
				case "/realtime/v1/sessions/game/out/records":
					outRequests.Add(1)
					after, _ := strconv.Atoi(r.URL.Query().Get("afterEventId"))
					records := make([]event, 0, len(test.output))
					for _, event := range test.output {
						if event.Seq > after {
							records = append(records, event)
						}
					}
					json.NewEncoder(w).Encode(map[string][]event{"records": records})
				default:
					t.Errorf("unexpected request to %s", r.URL.Path)
					http.NotFound(w, r)
				}
			}))
			defer server.Close()
			trigger := Trigger{base: server.URL, key: "fixture", client: server.Client()}
			lastEvent := "9"
			chat := store.Chat{Access: "fixture", LastEvent: &lastEvent, Messages: []conversation.Message{{
				ID: "user", Role: "user",
				Metadata: conversation.Object{"gameboxTurnOutcome": conversation.NewObject(test.saved)},
			}}}
			snapshot, err := trigger.Recover(t.Context(), "game", "", chat)
			if err != nil {
				t.Fatal(err)
			}
			if snapshot.Phase != test.phase || snapshot.Session == nil || snapshot.Session.IsStreaming {
				t.Fatalf("got recovery phase %q and session %#v, want settled %q", snapshot.Phase, snapshot.Session, test.phase)
			}
			if snapshot.Messages[0].Metadata.Text("gameboxTurnOutcome") != test.saved || outRequests.Load() != 1 {
				t.Fatalf("got recovery messages %#v with %d output reads", snapshot.Messages, outRequests.Load())
			}
		})
	}
}
