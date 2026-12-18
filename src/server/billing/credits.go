package billing

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"math/big"
	"net/http"
	"net/url"
	"os"
	"regexp"
	"strings"
	"time"

	"gamebox/src/server/jstext"
	"gamebox/src/server/store"

	"github.com/clerk/clerk-sdk-go/v2"
)

type Credits struct {
	Store   *store.Store
	backend clerk.Backend
}

func New(data *store.Store) Credits {
	config := &clerk.BackendConfig{HTTPClient: &http.Client{Timeout: 6 * time.Second}}
	if key := os.Getenv("CLERK_SECRET_KEY"); key != "" {
		config.Key = &key
	}
	if endpoint := os.Getenv("CLERK_API_URL"); endpoint != "" {
		config.URL = &endpoint
	}
	return Credits{Store: data, backend: clerk.NewBackend(config)}
}

var rate = regexp.MustCompile(`^\d+(?:\.\d{1,9})?$`)

func Metered() (bool, error) {
	return metered(os.Getenv("MODEL_INPUT_USD_PER_MILLION"), os.Getenv("MODEL_OUTPUT_USD_PER_MILLION"))
}

func metered(input, output string) (bool, error) {
	input, output = jstext.Trim(input), jstext.Trim(output)
	if input == "" && output == "" {
		return false, nil
	}
	if !rate.MatchString(input) || !rate.MatchString(output) {
		return false, errors.New("set both model prices to non-negative USD rates")
	}
	return strings.Trim(input, "0.") != "" || strings.Trim(output, "0.") != "", nil
}

func (c Credits) Balance(ctx context.Context, orgID string, reconcile bool) (*big.Int, error) {
	if orgID == "" {
		return big.NewInt(store.Dollar), nil
	}
	if c.Store == nil {
		return nil, errors.New("database unavailable")
	}
	if reconcile {
		c.reconcile(ctx, orgID)
	}
	return c.Store.CreditBalance(ctx, orgID)
}

func (c Credits) CanStart(ctx context.Context, orgID string) (bool, error) {
	active, err := Metered()
	if err != nil || !active {
		return !active, err
	}
	balance, err := c.Balance(ctx, orgID, false)
	if err != nil || balance.Sign() > 0 {
		return err == nil, err
	}
	balance, err = c.Balance(ctx, orgID, true)
	return err == nil && balance.Sign() > 0, err
}

func (c Credits) reconcile(ctx context.Context, orgID string) {
	var subscription struct {
		clerk.APIResource
		Items []clerk.SubscriptionItem `json:"subscription_items"`
	}
	apiReq := clerk.NewAPIRequest(http.MethodGet, "/organizations/"+url.PathEscape(orgID)+"/billing/subscription")
	err := c.backend.Call(ctx, apiReq, &subscription)
	if err == nil {
		now := time.Now().UTC()
		var keys []string
		for _, item := range subscription.Items {
			keys = append(keys, grantKeys(item, now)...)
		}
		err = c.Store.GrantCredits(ctx, orgID, keys, 10*store.Dollar)
	}
	if err != nil && ctx.Err() == nil {
		slog.ErrorContext(ctx, "Could not reconcile credits against the subscription", "errorType", fmt.Sprintf("%T", err))
	}
}

func grantKeys(item clerk.SubscriptionItem, now time.Time) []string {
	if item.Plan == nil || !item.Plan.HasBaseFee || item.IsFreeTrial || item.ID == "" || item.CreatedAt <= 0 {
		return nil
	}
	switch item.Status {
	case "active", "past_due", "canceled", "ended", "expired":
	default:
		return nil
	}
	from, to := time.UnixMilli(item.CreatedAt).UTC(), now.UTC()
	if item.EndedAt != nil {
		to = earlier(to, time.UnixMilli(*item.EndedAt).UTC())
	} else if item.PastDueAt != nil {
		to = earlier(to, time.UnixMilli(*item.PastDueAt).UTC())
	}
	months := (to.Year()-from.Year())*12 + int(to.Month()-from.Month()) + 1
	if to.Day() < from.Day() {
		months--
	}
	var keys []string
	for index := 0; index < months; index++ {
		keys = append(keys, fmt.Sprintf("subscription:%s:month:%d", item.ID, index))
	}
	return keys
}

func earlier(first, second time.Time) time.Time {
	if second.Before(first) {
		return second
	}
	return first
}
