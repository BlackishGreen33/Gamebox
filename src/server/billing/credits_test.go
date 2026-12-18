package billing

import (
	"reflect"
	"testing"
	"time"

	"github.com/clerk/clerk-sdk-go/v2"
)

func TestRatesAndCalendarGrants(t *testing.T) {
	for _, tc := range []struct {
		input, output string
		enabled       bool
		invalid       bool
	}{
		{"", "", false, false},
		{"0.00", "0", false, false},
		{"0.000000001", "0", true, false},
		{"0.25", "", false, true},
	} {
		enabled, err := metered(tc.input, tc.output)
		if enabled != tc.enabled || (err != nil) != tc.invalid {
			t.Fatalf("metered(%q, %q) = %v, %v", tc.input, tc.output, enabled, err)
		}
	}

	from := time.Date(2026, time.October, 31, 12, 0, 0, 0, time.UTC)
	now := time.Date(2026, time.December, 31, 12, 0, 0, 0, time.UTC)
	item := clerk.SubscriptionItem{ID: "test", Plan: &clerk.Plan{HasBaseFee: true}, Status: "active", CreatedAt: from.UnixMilli()}
	if keys := grantKeys(item, now); !reflect.DeepEqual(keys, []string{"subscription:test:month:0", "subscription:test:month:1", "subscription:test:month:2"}) {
		t.Fatalf("active grant keys = %v", keys)
	}
	end := now.AddDate(0, 0, -1).UnixMilli()
	item.Status, item.PastDueAt = "past_due", &end
	if keys := grantKeys(item, now); len(keys) != 2 {
		t.Fatalf("grants through paid months = %v", keys)
	}
	item.IsFreeTrial = true
	if keys := grantKeys(item, now); len(keys) != 0 {
		t.Fatalf("trial grant keys = %v", keys)
	}
}
