package conversation

import (
	"encoding/json"
	"maps"
	"regexp"
	"slices"
	"strings"
	"time"
	"unicode/utf16"

	"gamebox/src/server/httpjson"
	"gamebox/src/server/jstext"
)

type playerAnswer struct {
	partID string
	output Object
}

func parseAnswer(part Object) *playerAnswer {
	if ToolName(part) != "ask_player" || part.Text("state") != "output-available" {
		return nil
	}
	output := part.Object("output")
	var option, label, callID *string
	if json.Unmarshal(output["optionId"], &option) != nil || option == nil ||
		json.Unmarshal(output["label"], &label) != nil || label == nil ||
		json.Unmarshal(part["toolCallId"], &callID) != nil || callID == nil {
		return nil
	}
	if *option == "" && (*label != jstext.Trim(*label) || *label == "" || len(utf16.Encode([]rune(*label))) > 2000) {
		return nil
	}
	return &playerAnswer{partID: *callID, output: output.Select("optionId", "label")}
}

func lastAnswer(message Message) *playerAnswer {
	for index := len(message.Parts) - 1; index >= 0; index-- {
		if answer := parseAnswer(message.Parts[index]); answer != nil {
			return answer
		}
	}
	return nil
}

func DeliveryID(message Message) string {
	if message.Role == "user" {
		return "message-" + message.ID
	}
	if message.Role == "assistant" {
		if answer := lastAnswer(message); answer != nil {
			return "answer-" + answer.partID
		}
	}
	return ""
}

func PendingDelivery(messages []Message) string {
	if len(messages) == 0 {
		return ""
	}
	last := messages[len(messages)-1]
	if last.Role == "user" {
		return DeliveryID(last)
	}
	if len(last.Parts) > 0 {
		if answer := parseAnswer(last.Parts[len(last.Parts)-1]); answer != nil {
			return "answer-" + answer.partID
		}
	}
	return ""
}

func HasDelivery(messages []Message, id string) bool {
	if id == "" {
		return false
	}
	for _, message := range messages {
		if message.Role == "user" && DeliveryID(message) == id {
			return true
		}
		if message.Role == "assistant" {
			for _, part := range message.Parts {
				if ToolName(part) == "ask_player" && part.Text("state") == "output-available" && "answer-"+part.Text("toolCallId") == id {
					return true
				}
			}
		}
	}
	return false
}

func Outcome(messages []Message) string {
	if len(messages) > 0 {
		outcome := messages[len(messages)-1].Metadata.Text("gameboxTurnOutcome")
		switch outcome {
		case "idle", "stopped", "turnFailed", "turnLimited":
			return outcome
		}
	}
	return ""
}

func ReadInput(data json.RawMessage) (Message, bool) {
	var str string
	if json.Unmarshal(data, &str) == nil {
		data = json.RawMessage(str)
	}
	var record struct {
		Kind    string `json:"kind"`
		Payload struct {
			Trigger string `json:"trigger"`
			Message struct {
				ID       *string           `json:"id"`
				Role     string            `json:"role"`
				Parts    []json.RawMessage `json:"parts"`
				Metadata json.RawMessage   `json:"metadata"`
			} `json:"message"`
		} `json:"payload"`
	}
	if json.Unmarshal(data, &record) != nil || record.Kind != "message" || record.Payload.Trigger != "submit-message" {
		return Message{}, false
	}
	input := record.Payload.Message
	if input.ID == nil || input.Parts == nil || (input.Role != "user" && input.Role != "assistant") {
		return Message{}, false
	}
	message := Message{ID: *input.ID, Role: input.Role, Parts: make([]Object, 0, len(input.Parts))}
	for _, raw := range input.Parts {
		var part Object
		err := json.Unmarshal(raw, &part)
		if input.Role == "user" {
			var text *string
			if err != nil || part.Text("type") != "text" || json.Unmarshal(part["text"], &text) != nil || text == nil {
				return Message{}, false
			}
			message.Parts = append(message.Parts, part.Select("type", "text"))
		} else if err == nil && part != nil {
			message.Parts = append(message.Parts, part)
		}
	}
	if input.Role == "user" {
		var metadata Object
		json.Unmarshal(input.Metadata, &metadata)
		message.Metadata = ChatOptions(metadata)
	}
	return message, true
}

var (
	assetPath  = regexp.MustCompile(`^assets/[\w-]+\.(glb|gltf)$`)
	messageKey = regexp.MustCompile(`^[\w-]{1,128}$`)
)

func ValidMessageID(id string) bool {
	return messageKey.MatchString(id)
}

func ChatOptions(input Object) Object {
	options := input.Select("gameboxMode", "gameboxAsset", "gameboxSentAt", "gameboxReferences")
	if options["gameboxMode"] != nil {
		switch options.Text("gameboxMode") {
		case "auto", "chat", "plan", "build":
		default:
			return nil
		}
	}
	if path := options.Text("gameboxAsset"); options["gameboxAsset"] != nil && (len(path) > 110 || !assetPath.MatchString(path)) {
		return nil
	}
	if sent := options.Text("gameboxSentAt"); options["gameboxSentAt"] != nil {
		if _, err := time.Parse(time.RFC3339Nano, sent); err != nil || !strings.HasSuffix(sent, "Z") {
			delete(options, "gameboxSentAt")
		}
	}
	if data := options["gameboxReferences"]; data != nil {
		var refs []Object
		if json.Unmarshal(data, &refs) != nil || refs == nil || len(refs) > MaxReferences {
			return nil
		}
		for index, ref := range refs {
			id := ref.Text("gameId")
			if !httpjson.IsGUID(id) || (ref["messageId"] != nil && !ValidMessageID(ref.Text("messageId"))) {
				return nil
			}
			ref = ref.Select("gameId", "messageId")
			ref["gameId"] = NewObject(strings.ToLower(id))
			refs[index] = ref
		}
		options["gameboxReferences"] = NewObject(refs)
	}
	return options
}

func ApplyInput(messages []Message, input Message) []Message {
	if input.Role == "user" {
		for _, message := range messages {
			if message.ID == input.ID {
				return messages
			}
		}
		return append(slices.Clone(messages), input)
	}
	answer := lastAnswer(input)
	if answer == nil {
		return messages
	}
	thread := slices.Clone(messages)
	for index, message := range thread {
		if message.Role != "assistant" || message.ID != input.ID {
			continue
		}
		parts := slices.Clone(message.Parts)
		for index, part := range parts {
			if ToolName(part) == "ask_player" && part.Text("state") == "input-available" && part.Text("toolCallId") == answer.partID {
				part = maps.Clone(part)
				part["state"] = NewObject("output-available")
				part["output"] = NewObject(answer.output)
				parts[index] = part
			}
		}
		thread[index].Parts = parts
	}
	return thread
}
