package wish

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"strings"

	"github.com/CraigDevJohnson/the-lobby/internal/store"
)

// Secret is what Member buyer keys are made with. An array, so a short or
// empty one can't be used.
type Secret [32]byte

// ParseSecret reads the buyer-key parameter or WISH_BUYER_KEY. Its error
// never quotes the value.
func ParseSecret(text string) (Secret, error) {
	raw, err := base64.StdEncoding.DecodeString(strings.TrimSpace(text))
	if err != nil || len(raw) != len(Secret{}) {
		return Secret{}, errors.New("the wish buyer key must be 32 bytes in base64")
	}
	return Secret(raw), nil
}

// Buyer is a Member's buyer keys: Key is the one marks and holds are written
// under. Old is the one from before the secret, which is read and never
// written, and is empty when no secret is configured.
type Buyer struct {
	Key string
	Old string
}

func memberBuyerScope(m store.Member) []byte {
	return []byte("member\x00" + store.NormalizeEmail(m.Email) + "\x00" + m.Generation)
}

func memberBuyer(m store.Member) string {
	digest := sha256.Sum256(memberBuyerScope(m))
	return hex.EncodeToString(digest[:])
}

// MemberBuyer makes a Member's keys. A nil secret means none is configured,
// and the key is made as before. A secret that can't be read is an error and
// no keys, so no caller can fall back to the old one.
func MemberBuyer(ctx context.Context, secret func(context.Context) (Secret, error), m store.Member) (Buyer, error) {
	scope := memberBuyerScope(m)
	digest := sha256.Sum256(scope)
	old := hex.EncodeToString(digest[:])
	if secret == nil {
		return Buyer{Key: old}, nil
	}
	key, err := secret(ctx)
	if err != nil {
		return Buyer{}, fmt.Errorf("read the wish buyer key: %w", err)
	}
	mac := hmac.New(sha256.New, key[:])
	mac.Write(scope)
	return Buyer{Key: hex.EncodeToString(mac.Sum(nil)), Old: old}, nil
}
