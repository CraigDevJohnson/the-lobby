// Package app assembles the site server from its environment.
package app

import (
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	awsconfig "github.com/aws/aws-sdk-go-v2/config"
	"github.com/aws/aws-sdk-go-v2/service/dynamodb"
	"github.com/aws/aws-sdk-go-v2/service/ssm"
	"github.com/awslabs/aws-lambda-go-api-proxy/core"
	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"

	"github.com/CraigDevJohnson/the-lobby/internal/access"
	"github.com/CraigDevJohnson/the-lobby/internal/account"
	"github.com/CraigDevJohnson/the-lobby/internal/backend"
	"github.com/CraigDevJohnson/the-lobby/internal/devices"
	"github.com/CraigDevJohnson/the-lobby/internal/foundry"
	"github.com/CraigDevJohnson/the-lobby/internal/google"
	"github.com/CraigDevJohnson/the-lobby/internal/icloud"
	"github.com/CraigDevJohnson/the-lobby/internal/invite"
	"github.com/CraigDevJohnson/the-lobby/internal/linkimage"
	"github.com/CraigDevJohnson/the-lobby/internal/members"
	"github.com/CraigDevJohnson/the-lobby/internal/minecraft"
	"github.com/CraigDevJohnson/the-lobby/internal/origin"
	"github.com/CraigDevJohnson/the-lobby/internal/party"
	"github.com/CraigDevJohnson/the-lobby/internal/profile"
	"github.com/CraigDevJohnson/the-lobby/internal/recap"
	"github.com/CraigDevJohnson/the-lobby/internal/session"
	"github.com/CraigDevJohnson/the-lobby/internal/soccer"
	"github.com/CraigDevJohnson/the-lobby/internal/store"
	"github.com/CraigDevJohnson/the-lobby/internal/web"
	"github.com/CraigDevJohnson/the-lobby/internal/wish"
)

type Config struct {
	Env              string // SITE_ENV: dev, prod, or local
	BaseURL          string // SITE_BASE_URL
	AccessTeamDomain string // ACCESS_TEAM_DOMAIN
	AccessAUD        string // ACCESS_AUD
	AccessAdminAUD   string // ACCESS_ADMIN_AUD: the /admin application's audience (ADR 0010)
	OriginSecret     string // ORIGIN_SECRET
	Table            string // SESSIONS_TABLE; empty means in-memory
	SoccerURL        string // SOCCER_BACKEND_URL: the Let's Plan Soccer backend
	SoccerSigning    string // SOCCER_BACKEND_SIGNING: lambda, off, or empty for automatic
	MinecraftURL     string // MINECRAFT_BACKEND_URL: the Minecraft Launcher's backend
	MinecraftSigning string // MINECRAFT_BACKEND_SIGNING: lambda, off, or empty for automatic
	FoundryURL       string // FOUNDRY_BACKEND_URL: Foundry's backend, the foundry repo's controller
	FoundrySigning   string // FOUNDRY_BACKEND_SIGNING: lambda, off, or empty for automatic
	FoundryJoinURL   string // FOUNDRY_JOIN_URL: Foundry's join page, offered when its status can't be checked
	FoundryCampaigns string // FOUNDRY_CAMPAIGNS
	// GOOGLE_PARAMETERS: the Parameter Store path, ending in "/", under
	// which Add to Google Calendar's client-id, client-secret and token-key
	// SecureStrings live. Unset means that method isn't offered, and nor is
	// Add to iCloud Calendar, which seals its passwords with the same
	// token-key (ADR 0012).
	GoogleParameters string
	// SMTP_PARAMETERS: the Parameter Store path, ending in "/", under which
	// the SMTP login the site sends email with lives, the SecureStrings
	// username and password (ADR 0014). INVITE_FROM is the From header of
	// what it sends. Unless both are set the site sends no email: Lobby
	// Admin sends no invite, and the daily calendar update still moves a game
	// the league moved, and still turns itself off for a refused connection,
	// but emails nobody about it (ADR 0017, ADR 0022).
	SMTPParameters string
	InviteFrom     string // INVITE_FROM
	// WISH_PARAMETERS: the Parameter Store path, ending in "/", under which
	// Wish Lists' buyer-key SecureString lives (32 random bytes in standard
	// base64). WISH_BUYER_KEY holds that value directly for local runs,
	// verify-lobby and tests. Setting both refuses to start. With neither set,
	// Wish Lists warns once and uses unkeyed Member buyer keys.
	WishParameters string
	WishBuyerKey   string
	// The family device profiles (internal/profile): the two Gateway DNS
	// locations' DNS over HTTPS endpoints and the account's Gateway root
	// certificate as PEM. Unset means not configured yet.
	KidsDoHURL    string // KIDS_DOH_URL
	AdultsDoHURL  string // ADULTS_DOH_URL
	GatewayRootCA string // GATEWAY_ROOT_CA_PEM
}

func ConfigFromEnv() Config {
	env := os.Getenv("SITE_ENV")
	if env == "" {
		env = "local"
	}
	return Config{
		Env:              env,
		BaseURL:          os.Getenv("SITE_BASE_URL"),
		AccessTeamDomain: os.Getenv("ACCESS_TEAM_DOMAIN"),
		AccessAUD:        os.Getenv("ACCESS_AUD"),
		AccessAdminAUD:   os.Getenv("ACCESS_ADMIN_AUD"),
		OriginSecret:     os.Getenv("ORIGIN_SECRET"),
		Table:            os.Getenv("SESSIONS_TABLE"),
		SoccerURL:        os.Getenv("SOCCER_BACKEND_URL"),
		SoccerSigning:    os.Getenv("SOCCER_BACKEND_SIGNING"),
		MinecraftURL:     os.Getenv("MINECRAFT_BACKEND_URL"),
		MinecraftSigning: os.Getenv("MINECRAFT_BACKEND_SIGNING"),
		FoundryURL:       os.Getenv("FOUNDRY_BACKEND_URL"),
		FoundrySigning:   os.Getenv("FOUNDRY_BACKEND_SIGNING"),
		FoundryJoinURL:   os.Getenv("FOUNDRY_JOIN_URL"),
		FoundryCampaigns: os.Getenv("FOUNDRY_CAMPAIGNS"),
		GoogleParameters: os.Getenv("GOOGLE_PARAMETERS"),
		SMTPParameters:   os.Getenv("SMTP_PARAMETERS"),
		InviteFrom:       os.Getenv("INVITE_FROM"),
		WishParameters:   os.Getenv("WISH_PARAMETERS"),
		WishBuyerKey:     os.Getenv("WISH_BUYER_KEY"),
		KidsDoHURL:       os.Getenv("KIDS_DOH_URL"),
		AdultsDoHURL:     os.Getenv("ADULTS_DOH_URL"),
		GatewayRootCA:    os.Getenv("GATEWAY_ROOT_CA_PEM"),
	}
}

// NewStore picks DynamoDB when a table is configured, otherwise memory.
func NewStore(ctx context.Context, cfg Config) (store.Store, error) {
	if cfg.Table == "" {
		return store.NewMemory(), nil
	}
	awscfg, err := awsconfig.LoadDefaultConfig(ctx)
	if err != nil {
		return nil, fmt.Errorf("aws config: %w", err)
	}
	return store.NewDynamo(dynamodb.NewFromConfig(awscfg), cfg.Table), nil
}

// Site handles HTTP requests and the two scheduled calendar updates.
type Site struct {
	http.Handler
	DailyICloud, DailyGoogle func(context.Context) error
	// Connect opens the connections a Member's first Minecraft request needs.
	// The Lambda calls it before it takes a request.
	Connect func(context.Context)
}

func New(ctx context.Context, cfg Config, log *slog.Logger) (*Site, error) {
	st, err := NewStore(ctx, cfg)
	if err != nil {
		return nil, err
	}
	return newSite(ctx, cfg, st, log)
}

// newSite is the site that keeps its records in st.
func newSite(ctx context.Context, cfg Config, st store.Store, log *slog.Logger) (*Site, error) {
	var verifier access.Verifier
	if cfg.AccessTeamDomain != "" || cfg.AccessAUD != "" {
		v, err := access.NewCloudflare(ctx, cfg.AccessTeamDomain, cfg.AccessAUD)
		if err != nil {
			return nil, err
		}
		verifier = v
	} else {
		log.Warn("ACCESS_TEAM_DOMAIN and ACCESS_AUD are unset: sign-in is disabled")
	}
	if cfg.OriginSecret == "" {
		log.Warn("ORIGIN_SECRET is unset: requests that bypass Cloudflare are not refused")
	}
	h := &web.Handler{
		Env:      cfg.Env,
		Store:    st,
		Sessions: &session.Manager{Store: st, Secure: cfg.Env != "local"},
		Access:   verifier,
		UI:       web.UI(),
		Log:      log,
	}
	r := chi.NewRouter()
	// A Tool can relay the same 503 body as API Gateway. Mark every API
	// answer that reached the site so the browser only retries refusals.
	r.Use(middleware.Maybe(middleware.SetHeader("X-Lobby-Response", "1"), func(r *http.Request) bool {
		return strings.HasPrefix(r.URL.Path, "/api/")
	}))
	r.Use(middleware.RealIP)
	r.Use(requestLogger(log))
	r.Use(middleware.Recoverer)
	r.Use(timeouts(8*time.Second, map[string]time.Duration{
		// Ten Teams' games are many calls to Google or iCloud; the Lambda
		// allows 30s.
		soccer.AddGooglePath: 25 * time.Second,
		soccer.AddICloudPath: 25 * time.Second,
		// A change to the allowlist or a world's operators waits for each
		// running Minecraft world to take it.
		minecraft.PlayersPath:   25 * time.Second,
		minecraft.OperatorsPath: 25 * time.Second,
		// Adding a Member, or emailing their invite again, waits for the
		// Minecraft worlds' addresses and the invite email's SMTP exchange.
		members.AddPath:    20 * time.Second,
		members.InvitePath: 20 * time.Second,
	}))
	r.Use(origin.Require(cfg.OriginSecret))
	h.Routes(r)
	// One sender carries all of the site's emails: Lobby Admin's invite and
	// the daily calendar update's, about moved games and an update that
	// stopped. It reads the SMTP login once for them all.
	send := emailSender(cfg, log)
	tool, err := newSoccer(ctx, cfg, h, st, send, log)
	if err != nil {
		return nil, err
	}
	tool.Routes(r)
	launcher, err := newMinecraft(ctx, cfg, h, log)
	if err != nil {
		return nil, err
	}
	launcher.Routes(r)
	tabletop, err := newFoundry(ctx, cfg, h, log)
	if err != nil {
		return nil, err
	}
	tabletop.Routes(r)
	// The live line on each Tool's tile, in The VIP Lobby's order (#280). The
	// glance route checks the grant; a Tool here only says its line.
	h.Glances = []web.Glance{
		{Tool: soccer.Grant, Line: tool.Glance},
		{Tool: minecraft.Grant, Line: anyMember(launcher.Glance)},
		{Tool: foundry.Grant, Line: anyMember(tabletop.Glance)},
	}
	// Lobby Admin changes Member records in this environment's own table
	// (ADR 0013), behind the lobby-admin grant, and emails a new Member their
	// invite where the site sends email (ADR 0014). Its Site card asks each
	// Tool's backend through the Tool, signed as the Tool's own requests are.
	owner := newMembers(cfg, h, st, launcher, send, log)
	owner.Environment = cfg.Env
	owner.Calendars = cfg.GoogleParameters != ""
	owner.Backends = []members.Backend{
		{Tool: soccer.Grant, Configured: tool.Backend != "", Ping: tool.Ping, Upstream: tool.LeagueAnswering},
		{Tool: minecraft.Grant, Configured: launcher.Backend != "", Ping: launcher.Ping},
		{Tool: foundry.Grant, Configured: tabletop.Backend != "", Ping: tabletop.Ping},
	}
	owner.Routes(r)
	// A Member's own page about the devices they are signed in on (ADR 0021).
	(&account.Tool{Store: st, Current: h.CurrentMember, Log: log}).Routes(r)
	// A Foundry group's party is read from Foundry's backend through a signed
	// GET-only method (ADR 0026).
	partyTool := &party.Tool{
		Store:     st,
		Current:   h.CurrentMember,
		Campaigns: tabletop.CampaignsByWorldID,
		Get:       tabletop.Get,
		Log:       log,
	}
	partyTool.Routes(r)
	// A Foundry group's recap is a record in this environment's own table
	// (ADR 0023). It is given no backend; partyTool supplies only the plain
	// campaign choices for the group's settings.
	(&recap.Tool{Store: st, Current: h.CurrentMember, Campaigns: partyTool, Log: log}).Routes(r)
	// Wish Lists keeps the family's lists and their share settings in this
	// environment's own table (ADR 0019).
	wishTool, err := newWish(cfg, h, st, log)
	if err != nil {
		return nil, err
	}
	wishTool.Routes(r)
	family, err := newDevices(ctx, cfg, log)
	if err != nil {
		return nil, err
	}
	family.Routes(r)
	return &Site{Handler: r, DailyICloud: tool.DailyICloud, DailyGoogle: tool.DailyGoogle, Connect: connect(st, launcher, log)}, nil
}

// connectLimit is the longest Connect holds up the site's start.
const connectLimit = time.Second

// connect is the site's Connect. It opens the table's connection with a read
// of a session nobody has, and the Minecraft backend's without sending it a
// request. If either fails or isn't ready in time, the request that needs it
// opens its own.
func connect(st store.Store, launcher *minecraft.Tool, log *slog.Logger) func(context.Context) {
	return func(ctx context.Context) {
		ctx, cancel := context.WithTimeout(ctx, connectLimit)
		defer cancel()
		var tableErr, launcherErr error
		var wg sync.WaitGroup
		wg.Go(func() {
			if _, err := st.GetSession(ctx, "start-up"); !errors.Is(err, store.ErrNotFound) {
				tableErr = err
			}
		})
		if launcher.Backend != "" {
			wg.Go(func() { launcherErr = backend.Connect(ctx, launcher.Client, launcher.Backend) })
		}
		wg.Wait()
		if tableErr != nil || launcherErr != nil {
			log.Warn("the table or the Minecraft backend was not ready at start-up", "table", readiness(tableErr), "minecraft", readiness(launcherErr))
		}
	}
}

// readiness says how a start-up connection went. It names the kind of failure
// alone, because the words of an AWS refusal hold the account's number.
func readiness(err error) string {
	var refused interface {
		error
		ErrorCode() string
	}
	switch {
	case err == nil:
		return "ready"
	case errors.As(err, &refused):
		return "refused: " + refused.ErrorCode()
	case errors.Is(err, context.DeadlineExceeded):
		return "not in time"
	default:
		return "could not connect"
	}
}

// anyMember is a line that is the same for every Member who holds the Tool.
func anyMember(line func(context.Context) (string, bool)) func(context.Context, string) (string, bool) {
	return func(ctx context.Context, _ string) (string, bool) { return line(ctx) }
}

// emailSender is how the site sends email, through Fastmail (ADR 0014):
// Lobby Admin's invite to a Member, and the daily calendar update's emails
// to a Member when the league moves a game in their calendar (ADR 0017) and
// when a run turns their update off (ADR 0022). Unless SMTP_PARAMETERS and
// INVITE_FROM are both set it is nil, and the site sends none of them.
func emailSender(cfg Config, log *slog.Logger) func(context.Context, invite.Email) error {
	if cfg.SMTPParameters == "" || cfg.InviteFrom == "" {
		log.Warn("SMTP_PARAMETERS or INVITE_FROM is unset: the site sends no email, so Lobby Admin sends no invite and the daily calendar update emails nobody about a moved game or an update that stopped")
		return nil
	}
	sender := &invite.Sender{From: cfg.InviteFrom, Login: smtpLogin(cfg.SMTPParameters)}
	return sender.Send
}

// newMembers is Lobby Admin, which changes Member records in this
// environment's own table (ADR 0013), behind the lobby-admin grant. Where
// the site sends email (send isn't nil) it emails each new Member their
// invite, and again when asked, with the Minecraft worlds' addresses when the Launcher's backend
// is connected.
func newMembers(cfg Config, h *web.Handler, st store.Store, launcher *minecraft.Tool, send func(context.Context, invite.Email) error, log *slog.Logger) *members.Tool {
	tool := &members.Tool{Store: st, Check: h.Member, Log: log}
	if send == nil {
		return tool
	}
	tool.Invite = send
	tool.BaseURL = strings.TrimSuffix(cfg.BaseURL, "/")
	if launcher.Backend != "" {
		tool.Worlds = launcher.Worlds
	}
	return tool
}

func newWish(cfg Config, h *web.Handler, st store.Store, log *slog.Logger) (*wish.Tool, error) {
	buyerKey, err := WishBuyerKey(cfg)
	if err != nil {
		return nil, err
	}
	if buyerKey == nil {
		log.Warn("WISH_PARAMETERS and WISH_BUYER_KEY are unset: Wish Lists uses unkeyed buyer keys")
	}
	return &wish.Tool{
		Store:         st,
		Check:         h.CurrentMember,
		SecureCookies: h.Env != "local",
		Log:           log,
		FindImage:     linkimage.New().Find,
		BuyerKey:      buyerKey,
		// Whose wish? is a trial that production leaves out (#350).
		Game: h.Env != "prod",
	}, nil
}

// WishBuyerKey returns the reader for Wish Lists' buyer-key secret from cfg:
// WISH_PARAMETERS (Parameter Store, read lazily on first need and kept only
// after a good read), WISH_BUYER_KEY (direct base64 for local runs and tests),
// or nil when neither is set. Setting both is an error.
func WishBuyerKey(cfg Config) (func(context.Context) (wish.Secret, error), error) {
	switch {
	case cfg.WishParameters != "" && cfg.WishBuyerKey != "":
		return nil, errors.New("WISH_PARAMETERS and WISH_BUYER_KEY cannot both be set")
	case cfg.WishBuyerKey != "":
		key, err := wish.ParseSecret(cfg.WishBuyerKey)
		if err != nil {
			return nil, fmt.Errorf("WISH_BUYER_KEY: %w", err)
		}
		return func(context.Context) (wish.Secret, error) { return key, nil }, nil
	case cfg.WishParameters != "":
		return wishBuyerKey(cfg.WishParameters), nil
	default:
		return nil, nil
	}
}

func wishBuyerKey(path string) func(context.Context) (wish.Secret, error) {
	return cacheWishBuyerKey(func(ctx context.Context) (wish.Secret, error) {
		awscfg, err := awsconfig.LoadDefaultConfig(ctx)
		if err != nil {
			return wish.Secret{}, fmt.Errorf("aws config: %w", err)
		}
		name := path + "buyer-key"
		out, err := ssm.NewFromConfig(awscfg).GetParameters(ctx, &ssm.GetParametersInput{
			Names:          []string{name},
			WithDecryption: aws.Bool(true),
		})
		if err != nil {
			return wish.Secret{}, fmt.Errorf("read the wish buyer key: %w", err)
		}
		if len(out.InvalidParameters) > 0 {
			return wish.Secret{}, fmt.Errorf("the wish buyer key isn't set: missing %s", strings.Join(out.InvalidParameters, ", "))
		}
		for _, p := range out.Parameters {
			if aws.ToString(p.Name) == name {
				return wish.ParseSecret(aws.ToString(p.Value))
			}
		}
		return wish.Secret{}, fmt.Errorf("the wish buyer key isn't set: missing %s", name)
	})
}

func cacheWishBuyerKey(read func(context.Context) (wish.Secret, error)) func(context.Context) (wish.Secret, error) {
	var (
		mu  sync.Mutex
		got *wish.Secret
	)
	return func(ctx context.Context) (wish.Secret, error) {
		mu.Lock()
		defer mu.Unlock()
		if got != nil {
			return *got, nil
		}
		key, err := read(ctx)
		if err != nil {
			return wish.Secret{}, err
		}
		got = &key
		return key, nil
	}
}

// smtpLogin reads the SMTP username and password the site sends email with
// from Parameter Store the first time they are needed, and keeps them once
// read, as googleSettings does. A read that fails isn't kept, so the next
// email tries again.
func smtpLogin(path string) func(ctx context.Context) (string, string, error) {
	var (
		mu  sync.Mutex
		got *[2]string
	)
	return func(ctx context.Context) (string, string, error) {
		mu.Lock()
		defer mu.Unlock()
		if got != nil {
			return got[0], got[1], nil
		}
		awscfg, err := awsconfig.LoadDefaultConfig(ctx)
		if err != nil {
			return "", "", fmt.Errorf("aws config: %w", err)
		}
		names := []string{path + "username", path + "password"}
		out, err := ssm.NewFromConfig(awscfg).GetParameters(ctx, &ssm.GetParametersInput{Names: names, WithDecryption: aws.Bool(true)})
		if err != nil {
			return "", "", fmt.Errorf("read the SMTP login: %w", err)
		}
		if len(out.InvalidParameters) > 0 {
			return "", "", fmt.Errorf("the SMTP login isn't all set: missing %s", strings.Join(out.InvalidParameters, ", "))
		}
		v := map[string]string{}
		for _, p := range out.Parameters {
			v[aws.ToString(p.Name)] = strings.TrimSpace(aws.ToString(p.Value))
		}
		got = &[2]string{v[names[0]], v[names[1]]}
		return got[0], got[1], nil
	}
}

// newDevices serves the family device profiles at /admin behind their own
// Access application (ADR 0010), named by ACCESS_ADMIN_AUD. Unset, the
// routes serve without the check on a developer's computer and are refused
// anywhere else. The profiles come from KIDS_DOH_URL, ADULTS_DOH_URL and
// GATEWAY_ROOT_CA_PEM; until those are set the page says they are not
// configured, and a wrong value is logged here rather than stopping the
// site, since the plan that set it should have refused it.
func newDevices(ctx context.Context, cfg Config, log *slog.Logger) (*devices.Handler, error) {
	h := &devices.Handler{
		Env:   cfg.Env,
		Kids:  profile.Kids{DoHURL: cfg.KidsDoHURL, GatewayRootCA: cfg.GatewayRootCA},
		Adult: profile.Adult{DoHURL: cfg.AdultsDoHURL, GatewayRootCA: cfg.GatewayRootCA},
		UI:    web.UI(),
		Log:   log,
	}
	for name, render := range map[string]func() ([]byte, error){"kids": h.Kids.Render, "adult": h.Adult.Render} {
		if _, err := render(); err != nil {
			if errors.Is(err, profile.ErrNotConfigured) {
				log.Warn("the family device profiles are not configured yet", "profile", name, "err", err)
			} else {
				log.Error("a family device profile setting is wrong", "profile", name, "err", err)
			}
		}
	}
	if cfg.AccessAdminAUD == "" {
		if cfg.Env == "local" {
			log.Warn("ACCESS_ADMIN_AUD is unset: the family devices page serves without an Access check")
		} else {
			log.Warn("ACCESS_ADMIN_AUD is unset: the family devices page is refused until its Access application exists")
		}
		return h, nil
	}
	v, err := access.NewCloudflare(ctx, cfg.AccessTeamDomain, cfg.AccessAdminAUD)
	if err != nil {
		return nil, err
	}
	h.Access = v
	return h, nil
}

// localSoccerURL is where the soccer repo's `task run` listens.
const localSoccerURL = "http://127.0.0.1:8081"

const retiredDevSessionLinkSHA256 = "54b1c0926f7649a14f194d875c80eed7e5aa23ec8c535e511938af720c18a5c8"

// newSoccer connects the Let's Plan Soccer backend. On a developer's
// computer that is the backend's local server, called plainly; anywhere else
// it is the backend's Lambda address, called with signed requests (ADR 0006).
// SOCCER_BACKEND_SIGNING overrides that: "lambda" signs even locally, to try
// the deployed backend from a developer's computer, and "off" never signs.
// My calendar is kept in the site's own table, st (ADR 0011). send is how
// the daily calendar update emails a Member about a moved game or an update
// that stopped; nil where the site sends no email, and then games still move.
func newSoccer(ctx context.Context, cfg Config, h *web.Handler, st store.Store, send func(context.Context, invite.Email) error, log *slog.Logger) (*soccer.Tool, error) {
	tool := &soccer.Tool{
		Backend: strings.TrimSuffix(cfg.SoccerURL, "/"),
		BaseURL: cfg.BaseURL,
		// Shorter than the request timeout, so a slow backend is answered
		// as unavailable rather than cut off. Longer than the backend's own
		// 6 seconds, so a league that hangs is reported as the league's
		// outage and not as the backend's.
		Client: &http.Client{Timeout: 7 * time.Second},
		Log:    log,
		Check:  soccerAccess(h),
		Store:  st,
		Email:  send,
	}
	if cfg.Env == "dev" {
		tool.RetiredSessionLinkSHA256 = retiredDevSessionLinkSHA256
	}
	if cfg.GoogleParameters != "" {
		tool.Google = google.New(&http.Client{Timeout: 10 * time.Second})
		tool.GoogleSettings = googleSettings(cfg.GoogleParameters)
		tool.ICloud = icloud.New(&http.Client{Timeout: 10 * time.Second})
		tool.ICloudKey = func(ctx context.Context) ([]byte, error) {
			s, err := tool.GoogleSettings(ctx)
			return s.Key, err
		}
	}
	local := cfg.Env == "local"
	sign, err := signing("SOCCER_BACKEND_SIGNING", cfg.SoccerSigning, local)
	if err != nil {
		return nil, err
	}
	if tool.Backend == "" && local {
		tool.Backend = localSoccerURL
	}
	if tool.Backend == "" {
		log.Warn("SOCCER_BACKEND_URL is unset: Let's Plan Soccer answers as unavailable")
		return tool, nil
	}
	if !sign {
		if !local {
			log.Warn("SOCCER_BACKEND_SIGNING is off: requests to the Let's Plan Soccer backend are not signed")
		}
		return tool, nil
	}
	tool.Sign, err = signer(ctx, "soccer")
	if err != nil {
		return nil, err
	}
	return tool, nil
}

// googleSettings reads Add to Google Calendar's client ID, client secret and
// token key from Parameter Store the first time they are needed, and keeps
// them once read. They never pass through the Lambda's environment, so a
// role that can read the function's settings and the table still can't open
// a Member's Google token.
func googleSettings(path string) soccer.GoogleSettings {
	var (
		mu  sync.Mutex
		got *google.Settings
	)
	return func(ctx context.Context) (google.Settings, error) {
		mu.Lock()
		defer mu.Unlock()
		if got != nil {
			return *got, nil
		}
		awscfg, err := awsconfig.LoadDefaultConfig(ctx)
		if err != nil {
			return google.Settings{}, fmt.Errorf("aws config: %w", err)
		}
		names := []string{path + "client-id", path + "client-secret", path + "token-key"}
		out, err := ssm.NewFromConfig(awscfg).GetParameters(ctx, &ssm.GetParametersInput{Names: names, WithDecryption: aws.Bool(true)})
		if err != nil {
			return google.Settings{}, fmt.Errorf("read the Google settings: %w", err)
		}
		if len(out.InvalidParameters) > 0 {
			return google.Settings{}, fmt.Errorf("the Google settings aren't all set: missing %s", strings.Join(out.InvalidParameters, ", "))
		}
		v := map[string]string{}
		for _, p := range out.Parameters {
			v[aws.ToString(p.Name)] = strings.TrimSpace(aws.ToString(p.Value))
		}
		key, err := base64.StdEncoding.DecodeString(v[names[2]])
		if err != nil || len(key) != 32 {
			return google.Settings{}, errors.New("the Google token key must be 32 bytes in base64")
		}
		got = &google.Settings{ClientID: v[names[0]], ClientSecret: v[names[1]], Key: key}
		return *got, nil
	}
}

// timeouts gives every request d to answer, except the paths in longer.
func timeouts(d time.Duration, longer map[string]time.Duration) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		short := middleware.Timeout(d)(next)
		long := map[string]http.Handler{}
		for p, ld := range longer {
			long[p] = middleware.Timeout(ld)(next)
		}
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if h, ok := long[r.URL.Path]; ok {
				h.ServeHTTP(w, r)
				return
			}
			short.ServeHTTP(w, r)
		})
	}
}

// soccerAccess answers My calendar's access check from the Sign-in session
// and the Member record, re-read on every request, as launcherAccess does.
func soccerAccess(h *web.Handler) func(http.ResponseWriter, *http.Request) (soccer.Access, string, error) {
	return func(w http.ResponseWriter, r *http.Request) (soccer.Access, string, error) {
		email, tools, err := h.Member(w, r)
		if err != nil {
			return soccer.SignedOut, "", err
		}
		if email == "" {
			return soccer.SignedOut, "", nil
		}
		if slices.Contains(tools, soccer.Grant) {
			return soccer.Granted, email, nil
		}
		return soccer.NoAccess, email, nil
	}
}

// newMinecraft connects the Minecraft Launcher's backend the same way as the
// Let's Plan Soccer backend, behind the Launcher's own access check. It has no
// local default: until MINECRAFT_BACKEND_URL names a backend, the page says
// no server is configured, on a developer's computer too.
func newMinecraft(ctx context.Context, cfg Config, h *web.Handler, log *slog.Logger) (*minecraft.Tool, error) {
	tool := &minecraft.Tool{
		Backend: strings.TrimSuffix(cfg.MinecraftURL, "/"),
		Check:   launcherAccess(h),
		Client:  &http.Client{Timeout: 7 * time.Second},
		Patient: &http.Client{Timeout: 23 * time.Second},
		Log:     log,
		Goals:   h.Store,
		Current: h.CurrentMember,
	}
	local := cfg.Env == "local"
	sign, err := signing("MINECRAFT_BACKEND_SIGNING", cfg.MinecraftSigning, local)
	if err != nil {
		return nil, err
	}
	if tool.Backend == "" {
		log.Warn("MINECRAFT_BACKEND_URL is unset: the Minecraft Launcher says no server is configured")
		return tool, nil
	}
	if !sign {
		if !local {
			log.Warn("MINECRAFT_BACKEND_SIGNING is off: requests to the Minecraft Launcher's backend are not signed")
		}
		return tool, nil
	}
	tool.Sign, err = signer(ctx, "minecraft")
	if err != nil {
		return nil, err
	}
	return tool, nil
}

// launcherAccess answers the Minecraft routes' access check for the grants a
// route accepts (the Launcher's, or Minecraft Admin's) from the Sign-in
// session and the Member record, re-read on every request.
func launcherAccess(h *web.Handler) func(http.ResponseWriter, *http.Request, ...string) (minecraft.Access, string, error) {
	return func(w http.ResponseWriter, r *http.Request, grants ...string) (minecraft.Access, string, error) {
		email, tools, err := h.Member(w, r)
		if err != nil {
			return minecraft.SignedOut, "", err
		}
		if email == "" {
			return minecraft.SignedOut, "", nil
		}
		for _, g := range grants {
			if slices.Contains(tools, g) {
				return minecraft.Granted, email, nil
			}
		}
		return minecraft.NoAccess, email, nil
	}
}

// newFoundry connects Foundry's backend, the foundry repo's controller, the
// same way as the Minecraft Launcher's, behind Foundry's own access check.
// It has no local default either: until FOUNDRY_BACKEND_URL names a backend,
// a Member with the grant is told no server is configured. FOUNDRY_JOIN_URL,
// when set, is held to the controller's rule for its join page.
func newFoundry(ctx context.Context, cfg Config, h *web.Handler, log *slog.Logger) (*foundry.Tool, error) {
	if cfg.FoundryJoinURL != "" && !foundry.ValidJoinURL(cfg.FoundryJoinURL) {
		return nil, fmt.Errorf("FOUNDRY_JOIN_URL %q: want exactly https://host[:port]/join, or unset", cfg.FoundryJoinURL)
	}
	tool := &foundry.Tool{
		Backend:            strings.TrimSuffix(cfg.FoundryURL, "/"),
		Check:              foundryAccess(h),
		JoinURL:            cfg.FoundryJoinURL,
		CampaignsByWorldID: foundry.LoadCampaigns(cfg.FoundryCampaigns, log),
		Client:             &http.Client{Timeout: 7 * time.Second},
		Log:                log,
	}
	local := cfg.Env == "local"
	sign, err := signing("FOUNDRY_BACKEND_SIGNING", cfg.FoundrySigning, local)
	if err != nil {
		return nil, err
	}
	if tool.Backend == "" {
		log.Warn("FOUNDRY_BACKEND_URL is unset: Foundry says no server is configured")
		return tool, nil
	}
	if !sign {
		if !local {
			log.Warn("FOUNDRY_BACKEND_SIGNING is off: requests to Foundry's backend are not signed")
		}
		return tool, nil
	}
	tool.Sign, err = signer(ctx, "foundry")
	if err != nil {
		return nil, err
	}
	return tool, nil
}

// foundryAccess answers Foundry's access check for the grants a route accepts
// from the Sign-in session and the Member record, re-read on every request,
// as launcherAccess does for the Launcher.
func foundryAccess(h *web.Handler) func(http.ResponseWriter, *http.Request, ...string) (foundry.Access, string, error) {
	return func(w http.ResponseWriter, r *http.Request, grants ...string) (foundry.Access, string, error) {
		email, tools, err := h.Member(w, r)
		if err != nil {
			return foundry.SignedOut, "", err
		}
		if email == "" {
			return foundry.SignedOut, "", nil
		}
		for _, t := range tools {
			if slices.Contains(grants, t) {
				return foundry.Granted, email, nil
			}
		}
		return foundry.NoAccess, email, nil
	}
}

// signing reads a backend's *_BACKEND_SIGNING setting: unset signs everywhere
// but a developer's computer, "lambda" always signs and "off" never does.
// Anything else stops the site from starting.
func signing(name, value string, local bool) (bool, error) {
	switch value {
	case "":
		return !local, nil
	case "lambda":
		return true, nil
	case "off":
		return false, nil
	}
	return false, fmt.Errorf("%s %q: want lambda, off, or unset", name, value)
}

// signer signs requests to a Tool backend's Lambda address with the site's
// own AWS credentials (ADR 0006).
func signer(ctx context.Context, tool string) (func(*http.Request, []byte) error, error) {
	awscfg, err := awsconfig.LoadDefaultConfig(ctx)
	if err != nil {
		return nil, fmt.Errorf("aws config: %w", err)
	}
	if awscfg.Region == "" {
		return nil, fmt.Errorf("signing requests to the %s backend needs an AWS region (AWS_REGION)", tool)
	}
	return backend.SigV4(awscfg.Credentials, awscfg.Region), nil
}

// requestLogger writes one line per request. The query string is left out so
// that no secret in an address, such as a Member link, reaches this log, and
// a calendar link is logged as its route, without its token. This is the
// only log that records paths: API Gateway's access log in front of the
// Lambda leaves the path out for the same reason (#28), so when the request
// came through API Gateway the line carries its request id, "rid", and the
// two logs can be read together.
func requestLogger(log *slog.Logger) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			start := time.Now()
			ww := middleware.NewWrapResponseWriter(w, r.ProtoMajor)
			next.ServeHTTP(ww, r)
			path := loggedPath(r.URL.Path)
			attrs := []any{
				"method", r.Method,
				"path", path,
				"status", ww.Status(),
				"bytes", ww.BytesWritten(),
				"ms", time.Since(start).Milliseconds(),
				"ua", r.UserAgent(),
			}
			if rid := gatewayRequestID(r.Context()); rid != "" {
				attrs = append(attrs, "rid", rid)
			}
			log.Info("request", attrs...)
		})
	}
}

// gatewayRequestID is API Gateway's id for the request, the requestId its
// access log records, when the request came in through the Lambda adapter.
// On a developer's computer there is none.
func gatewayRequestID(ctx context.Context) string {
	if rc, ok := core.GetAPIGatewayV2ContextFromContext(ctx); ok {
		return rc.RequestID
	}
	return ""
}

// loggedPath is the path as the request log records it. Anything under the
// calendar link address is logged as the route, whatever the method or the
// outcome, so a Session link's token or a Member link's secret never reaches
// the request log. The two kinds of link are told apart, so the log still
// counts which calendar apps fetch each.
func loggedPath(path string) string {
	switch {
	case strings.HasPrefix(path, soccer.LinkPrefix+"member/"):
		return soccer.MemberLinkRoute
	case strings.HasPrefix(path, soccer.LinkPrefix):
		return soccer.LinkRoute
	}
	return path
}
