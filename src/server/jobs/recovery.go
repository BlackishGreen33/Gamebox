package jobs

import (
	"context"
	"encoding/json"
	"strconv"
	"strings"

	"gamebox/src/server/conversation"
	"gamebox/src/server/store"
)

const maxSafeInteger = 9_007_199_254_740_991

type Replay struct {
	PublicAccessToken string  `json:"publicAccessToken"`
	LastEventID       *string `json:"lastEventId,omitempty"`
	IsStreaming       bool    `json:"isStreaming"`
	ActiveInputSeq    *int64  `json:"activeInputSeq,omitempty"`
}

type Snapshot struct {
	Messages       []conversation.Message `json:"messages"`
	HasPreview     bool                   `json:"hasPreview"`
	Phase          string                 `json:"phase"`
	Received       bool                   `json:"received"`
	Session        *Replay                `json:"session,omitempty"`
	FailedInputSeq *int64                 `json:"failedInputSeq,omitempty"`
}

type boundary struct {
	seq             int64
	resume, through *int64
}

func (b boundary) observation() *int64 {
	if b.through != nil {
		return b.through
	}
	return b.resume
}

type recoveryRecords struct {
	completed     []boundary
	inputFloor    *int64
	input         []Record
	outputLimited bool
	err           error
}

func cursor(text string) *int64 {
	if text == "" || strings.ContainsFunc(text, func(r rune) bool { return r < '0' || r > '9' }) {
		return nil
	}
	value, err := strconv.ParseInt(text, 10, 64)
	if err != nil || value > maxSafeInteger {
		return nil
	}
	return &value
}

func (r Record) header(name string) string {
	for _, pair := range r.Headers {
		if pair[0] == name {
			return pair[1]
		}
	}
	return ""
}

func (r Record) isLengthFinish() bool {
	if r.header("trigger-control") != "" {
		return false
	}
	data := r.Data
	var text string
	if json.Unmarshal(data, &text) == nil {
		data = json.RawMessage(text)
	}
	var chunk struct {
		Type         string `json:"type"`
		FinishReason string `json:"finishReason"`
	}
	return json.Unmarshal(data, &chunk) == nil && chunk.Type == "finish" && chunk.FinishReason == "length"
}

type inputRecords struct {
	rows []Record
	err  error
}

func (t Trigger) readRecoveryRecords(ctx context.Context, id string, saved int64, readInputEarly, readLegacyFinish bool) recoveryRecords {
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	var early chan inputRecords
	if saved < 0 || readInputEarly {
		early = make(chan inputRecords, 1)
		go func() {
			input, err := t.Records(ctx, id, "in", nil)
			early <- inputRecords{rows: input, err: err}
		}()
	}
	first := saved
	if readLegacyFinish && saved > 0 {
		first--
	}
	var after *int64
	if first > 0 {
		previous := first - 1
		after = &previous
	}
	output, err := t.Records(ctx, id, "out", after)
	if err != nil {
		return recoveryRecords{err: err}
	}
	result := recoveryRecords{}
	for index, record := range output {
		if record.Sequence < saved || record.header("trigger-control") != "turn-complete" {
			continue
		}
		mark := boundary{
			seq: record.Sequence, resume: cursor(record.header("session-in-event-id")),
			through: cursor(record.header("session-in-consumed-id")),
		}
		result.completed = append(result.completed, mark)
		if mark.seq == saved {
			result.inputFloor = mark.resume
			// Older workers persisted "idle" even after a model output limit.
			if readLegacyFinish && index > 0 {
				finish := output[index-1]
				result.outputLimited = finish.Sequence == saved-1 && finish.isLengthFinish()
			}
		}
	}
	if early != nil {
		initial := <-early
		if saved < 0 && initial.err != nil {
			return recoveryRecords{err: initial.err}
		}
		latest := int64(-1)
		if count := len(initial.rows); count > 0 {
			latest = initial.rows[count-1].Sequence
		}
		stale := false
		if readInputEarly {
			for _, mark := range result.completed {
				if observed := mark.observation(); mark.seq > saved && observed != nil && *observed > latest {
					stale = true
					break
				}
			}
		}
		if initial.err == nil && !stale {
			for _, record := range initial.rows {
				if result.inputFloor == nil || record.Sequence > *result.inputFloor {
					result.input = append(result.input, record)
				}
			}
			return result
		}
	}
	result.input, result.err = t.Records(ctx, id, "in", result.inputFloor)
	return result
}

type submission struct {
	message conversation.Message
	seq     int64
}

func (t Trigger) Recover(ctx context.Context, id, pending string, chat store.Chat) (Snapshot, error) {
	messages := chat.Messages
	outcome := conversation.Outcome(messages)
	opening := outcome == "" && len(messages) == 1 && messages[0].Role == "user" && chat.LastEvent == nil
	settled := outcome
	if settled == "" {
		settled = "idle"
		if count := len(messages); count > 0 && messages[count-1].Role == "user" {
			settled = "turnFailed"
		}
	}
	snapshot := Snapshot{
		Phase: settled, HasPreview: chat.HasPreview,
		Received: !opening && conversation.HasDelivery(messages, pending),
	}

	saved := int64(-1)
	if chat.LastEvent != nil {
		if value := cursor(*chat.LastEvent); value != nil {
			saved = *value
		}
	}
	earlyCtx, cancel := context.WithCancel(ctx)
	defer cancel()
	var early chan recoveryRecords
	if saved >= 0 {
		early = make(chan recoveryRecords, 1)
		// ponytail: Short settled chats can read the input tail while looking up the session.
		readInputEarly := (outcome == "idle" || outcome == "turnLimited") && pending == "" && len(messages) <= 8
		go func() { early <- t.readRecoveryRecords(earlyCtx, id, saved, readInputEarly, outcome == "idle") }()
	}
	session, err := t.Session(ctx, id)
	if err != nil {
		return Snapshot{}, err
	}
	if session == nil || session.ClosedAt != nil {
		if session != nil {
			snapshot.Phase = "sessionClosed"
		} else if opening {
			snapshot.Phase = "start"
		}
		snapshot.Messages = conversation.Display(messages)
		return snapshot, nil
	}

	var records recoveryRecords
	if early != nil {
		records = <-early
	} else {
		records = t.readRecoveryRecords(ctx, id, saved, false, false)
	}
	if records.err != nil {
		return Snapshot{}, records.err
	}
	if err := ctx.Err(); err != nil {
		return Snapshot{}, err
	}
	recent := ""
	if outcome == "" {
		recent = conversation.PendingDelivery(messages)
	}
	var next *submission
	for _, record := range records.input {
		message, ok := conversation.ReadInput(record.Data)
		if !ok {
			continue
		}
		delivery := conversation.DeliveryID(message)
		if delivery == "" {
			continue
		}
		snapshot.Received = snapshot.Received || delivery == pending
		if next == nil && (opening || records.inputFloor != nil || delivery == recent || !conversation.HasDelivery(messages, delivery)) {
			next = &submission{message: message, seq: record.Sequence}
		}
	}
	if opening && next == nil {
		snapshot.Phase = "start"
		snapshot.Messages = conversation.Display(messages)
		return snapshot, nil
	}
	access := chat.Access
	if access == "" {
		access, err = t.MintSession(ctx, id)
		if err != nil {
			return Snapshot{}, err
		}
	}
	snapshot.Session = &Replay{PublicAccessToken: access, LastEventID: chat.LastEvent}
	if next == nil {
		if records.outputLimited {
			snapshot.Phase = "turnLimited"
		}
		snapshot.Messages = conversation.Display(messages)
		return snapshot, nil
	}
	snapshot.Messages = conversation.Display(conversation.ApplyInput(messages, next.message))

	replayAfter := saved
	for index := len(records.completed) - 1; index >= 0; index-- {
		mark := records.completed[index]
		if observed := mark.observation(); observed != nil && *observed < next.seq {
			replayAfter = max(saved, mark.seq)
			break
		}
	}
	finished := false
	for _, mark := range records.completed {
		if mark.seq > replayAfter && mark.resume != nil && *mark.resume >= next.seq {
			finished = true
			break
		}
	}
	var run *Run
	if !finished && session.CurrentRunID != "" {
		run, err = t.Run(ctx, session.CurrentRunID)
		if err != nil {
			return Snapshot{}, err
		}
	}
	if !finished && (run == nil || *run.IsCompleted || run.Status == "CANCELED" || run.Status == "EXPIRED") {
		snapshot.Phase = "turnFailed"
		if run != nil && run.Status != "COMPLETED" {
			snapshot.FailedInputSeq = &next.seq
		}
		return snapshot, nil
	}
	snapshot.Phase = "queued"
	if run != nil && run.Status == "PENDING_VERSION" {
		snapshot.Phase = "waitingForWorker"
	}
	snapshot.Session.LastEventID = nil
	if replayAfter >= 0 {
		last := strconv.FormatInt(replayAfter, 10)
		snapshot.Session.LastEventID = &last
	}
	snapshot.Session.IsStreaming = true
	snapshot.Session.ActiveInputSeq = &next.seq
	return snapshot, nil
}
