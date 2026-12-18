package conversation

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"unicode/utf16"

	"gamebox/src/server/jstext"
)

var (
	ErrMessageNotFound = errors.New("Message not found")
	ErrReference       = errors.New("Conversation reference unavailable")
	ErrEmpty           = errors.New("Conversation is empty")
)

type Reference struct {
	GameID    string `json:"gameId"`
	MessageID string `json:"messageId,omitempty"`
}

type History struct {
	Title    string
	Messages []Message
}

type Line struct {
	Role string `json:"role"`
	Text string `json:"text"`
}

const MaxReferences = 4
const maxReferenceUnits = 6000

func Through(messages []Message, id string) ([]Message, error) {
	if id == "" {
		return messages, nil
	}
	for index, message := range messages {
		if message.ID == id {
			return messages[:index+1], nil
		}
	}
	return nil, ErrMessageNotFound
}

func Transcript(messages []Message) []Line {
	lines := make([]Line, 0, len(messages))
	for _, message := range messages {
		if line, ok := visibleLine(message); ok {
			lines = append(lines, line)
		}
	}
	return lines
}

func visibleLine(message Message) (Line, bool) {
	if message.Role != "user" && message.Role != "assistant" {
		return Line{}, false
	}
	var sections []string
	for index, part := range message.Parts {
		if part.Text("type") == "text" {
			text := part.Text("text")
			if jstext.Trim(text) != "" && !IsReference(text, index) {
				sections = append(sections, text)
			}
		} else if ToolName(part) == "ask_player" {
			prompt := part.Object("input").Text("question")
			if prompt == "" {
				continue
			}
			section := "> " + prompt
			if part.Text("state") == "output-available" {
				if label := part.Object("output").Text("label"); label != "" {
					section += "\n>\n> " + label
				}
			}
			sections = append(sections, section)
		}
	}
	return Line{Role: message.Role, Text: strings.Join(sections, "\n\n")}, len(sections) > 0
}

func Fork(messages []Message) []Message {
	fork := make([]Message, 0, len(messages))
	for _, message := range messages {
		line, ok := visibleLine(message)
		if !ok {
			continue
		}
		parts := []Object{{"type": NewObject("text"), "text": NewObject(line.Text)}}
		for index, part := range message.Parts {
			if part.Text("type") == "text" && IsReference(part.Text("text"), index) {
				parts = append(parts, part)
			}
		}
		options := ChatOptions(message.Metadata)
		delete(options, "gameboxAsset")
		fork = append(fork, Message{
			ID: message.ID, Role: line.Role, Parts: parts,
			Metadata: options,
		})
	}
	if len(fork) > 0 {
		if fork[len(fork)-1].Metadata == nil {
			fork[len(fork)-1].Metadata = make(Object)
		}
		fork[len(fork)-1].Metadata["gameboxTurnOutcome"] = NewObject("idle")
	}
	return fork
}

func Context(references []Reference, sources map[string]History) (*string, error) {
	if len(references) == 0 {
		return nil, nil
	}
	type excerpt struct {
		Title      string          `json:"title"`
		Truncated  bool            `json:"truncated"`
		Transcript json.RawMessage `json:"transcript"`
	}
	excerpts := make([]excerpt, 0, len(references))
	for _, reference := range references {
		source, ok := sources[reference.GameID]
		if !ok {
			return nil, ErrReference
		}
		through, err := Through(source.Messages, reference.MessageID)
		if err != nil {
			return nil, ErrReference
		}
		lines := Transcript(through)
		rows := make([]string, len(lines))
		for index, line := range lines {
			rows[index] = line.Role + ": " + line.Text
		}
		text, truncated := referenceTail(strings.Join(rows, "\n\n"))
		excerpts = append(excerpts, excerpt{Title: source.Title, Truncated: truncated, Transcript: text})
	}
	var encoded bytes.Buffer
	encoder := json.NewEncoder(&encoded)
	encoder.SetEscapeHTML(false)
	if err := encoder.Encode(excerpts); err != nil {
		return nil, err
	}
	result := ReferenceContextPrefix + strings.TrimSuffix(encoded.String(), "\n")
	return &result, nil
}

func referenceTail(text string) (json.RawMessage, bool) {
	units := utf16.Encode([]rune(text))
	truncated := len(units) > maxReferenceUnits
	if truncated {
		units = units[len(units)-maxReferenceUnits:]
	}
	var escaped string
	// JavaScript's slice can retain only the trailing half of a surrogate pair.
	if len(units) != 0 && units[0] >= 0xdc00 && units[0] <= 0xdfff {
		escaped = fmt.Sprintf(`\u%04x`, units[0])
		units = units[1:]
	}
	var encoded bytes.Buffer
	encoder := json.NewEncoder(&encoded)
	encoder.SetEscapeHTML(false)
	encoder.Encode(string(utf16.Decode(units)))
	value := bytes.TrimSuffix(encoded.Bytes(), []byte{'\n'})
	if escaped != "" {
		value = []byte(`"` + escaped + string(value[1:]))
	}
	return value, truncated
}
