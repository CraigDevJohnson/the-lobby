// The site server. With no arguments it serves HTTP: on Lambda through the
// API Gateway adapter, otherwise on a local port. On Lambda it also runs the
// calendar updates when the daily rule's events arrive (ADR 0018). With
// arguments it runs an Owner command, for example
// `site member add someone@example.com soccer` or `site profile kids`.
package main

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/aws/aws-lambda-go/events"
	"github.com/aws/aws-lambda-go/lambda"
	"github.com/awslabs/aws-lambda-go-api-proxy/httpadapter"

	"github.com/CraigDevJohnson/the-lobby/internal/app"
	"github.com/CraigDevJohnson/the-lobby/internal/members"
	"github.com/CraigDevJohnson/the-lobby/internal/profile"
	"github.com/CraigDevJohnson/the-lobby/internal/store"
	"github.com/CraigDevJohnson/the-lobby/internal/tools"
	"github.com/CraigDevJohnson/the-lobby/internal/wish"
)

var errRekeyNeeded = errors.New("old wish buyer keys remain")

func main() {
	log := slog.New(slog.NewJSONHandler(os.Stderr, nil))
	ctx := context.Background()
	cfg := app.ConfigFromEnv()

	if len(os.Args) > 1 {
		if err := runCommand(ctx, cfg, os.Args[1:]); err != nil {
			if !errors.Is(err, errRekeyNeeded) {
				fmt.Fprintln(os.Stderr, "error:", err)
			}
			os.Exit(1)
		}
		return
	}

	site, err := app.New(ctx, cfg, log)
	if err != nil {
		log.Error("start", "err", err)
		os.Exit(1)
	}
	if os.Getenv("AWS_LAMBDA_RUNTIME_API") != "" {
		// Lambda gives a function more CPU while it starts than while it
		// answers, so these connections cost far less here than in a Member's
		// first request.
		site.Connect(ctx)
		lambda.Start(lambdaHandler(site))
		return
	}
	addr := os.Getenv("SITE_ADDR")
	if addr == "" {
		addr = "127.0.0.1:8080"
	}
	srv := &http.Server{Addr: addr, Handler: site, ReadHeaderTimeout: 5 * time.Second}
	log.Info("listening", "addr", "http://"+addr, "env", cfg.Env)
	if err := srv.ListenAndServe(); err != nil {
		log.Error("serve", "err", err)
		os.Exit(1)
	}
}

// HTTP requests always go through the API Gateway adapter. A scheduled task
// selects one provider so each run has its own Lambda time budget.
func lambdaHandler(site *app.Site) func(context.Context, json.RawMessage) (any, error) {
	proxy := httpadapter.NewV2(site)
	return func(ctx context.Context, raw json.RawMessage) (any, error) {
		var request events.APIGatewayV2HTTPRequest
		if json.Unmarshal(raw, &request) == nil && request.RequestContext.HTTP.Method != "" {
			return proxy.ProxyWithContext(ctx, request)
		}
		var scheduled struct {
			Task string `json:"task"`
		}
		if json.Unmarshal(raw, &scheduled) == nil {
			switch scheduled.Task {
			case "icloud-daily":
				return nil, site.DailyICloud(ctx)
			case "google-daily":
				return nil, site.DailyGoogle(ctx)
			}
		}
		return nil, errors.New("unrecognized event")
	}
}

const usage = `usage:
  site member add <email> [tool ...]   invite a Member, or set their Tools
                                       (minecraft-admin also gives minecraft, foundry-admin foundry)
  site member remove <email>           remove a Member (their Sign-in sessions stop working at once)
  site member list
  site profile kids [--out FILE] [--ca-file FILE]
                                       write the kids iPad profile from KIDS_DOH_URL and
                                       GATEWAY_ROOT_CA_PEM, or the certificate file named
  site profile adult [--out FILE] [--ca-file FILE]
                                       write the adult iPhone profile from ADULTS_DOH_URL and
                                       GATEWAY_ROOT_CA_PEM, or the certificate file named
  site wish rekey [--check]            move current Members' Wish Lists purchase marks and holds
                                       to keyed buyer keys (--check writes nothing and exits 1
                                       when anything would move)`

func runCommand(ctx context.Context, cfg app.Config, args []string) error {
	if len(args) < 2 {
		return fmt.Errorf("%s", usage)
	}
	switch args[0] {
	case "member":
		st, err := app.NewStore(ctx, cfg)
		if err != nil {
			return err
		}
		return memberCommand(ctx, st, args[1:])
	case "profile":
		return profileCommand(cfg, args[1:])
	case "wish":
		return wishCommand(ctx, cfg, args[1:], os.Stdout)
	}
	return fmt.Errorf("%s", usage)
}

// memberCommand is the Owner's Member list (ADR 0004), run against the
// environment's own table.
func memberCommand(ctx context.Context, st store.Store, args []string) error {
	switch args[0] {
	case "add":
		if len(args) < 2 {
			return fmt.Errorf("%s", usage)
		}
		email := store.NormalizeEmail(args[1])
		if !strings.Contains(email, "@") {
			return fmt.Errorf("%q is not an email address", args[1])
		}
		now := time.Now().UTC()
		grants := tools.WithIncluded(args[2:])
		// The write holds only if the table still has what was read here: no
		// record for a new Member, or the same invitation of an existing one
		// with the same Tools.
		m, err := st.GetMember(ctx, email)
		read := m
		write := func(ctx context.Context, m store.Member) error { return st.ReplaceMember(ctx, read, m) }
		switch {
		case errors.Is(err, store.ErrRemoving):
			return errors.New("that address is still being removed, so nothing was written; run member remove for it again, then add it")
		case errors.Is(err, store.ErrNotFound):
			m, err = store.NewMember(email, grants, now)
			if err != nil {
				return err
			}
			write = st.CreateMember
		case err != nil:
			return err
		default:
			m.Email = email
			m.Tools = grants
			m.AddedAt = now
		}
		if m.Tools == nil {
			m.Tools = []string{}
		}
		switch err := write(ctx, m); {
		case errors.Is(err, store.ErrConflict):
			return errors.New("the Member was added, changed, removed or invited again while this ran, so nothing was written; run the command again")
		case err != nil:
			return err
		}
		fmt.Printf("member %s: tools %v\n", m.Email, m.Tools)
	case "remove":
		if len(args) != 2 {
			return fmt.Errorf("%s", usage)
		}
		if err := members.Remove(ctx, st, args[1]); err != nil {
			return err
		}
		fmt.Printf("removed %s\n", store.NormalizeEmail(args[1]))
	case "list":
		members, err := st.ListMembers(ctx)
		if err != nil {
			return err
		}
		for _, m := range members {
			fmt.Printf("%s\t%s\t%s\n", m.Email, strings.Join(m.Tools, ","), m.AddedAt.Format(time.RFC3339))
		}
	default:
		return fmt.Errorf("%s", usage)
	}
	return nil
}

// profileCommand writes one of the family device profiles (internal/profile)
// to disk, reading the same settings the server reads: KIDS_DOH_URL,
// ADULTS_DOH_URL and GATEWAY_ROOT_CA_PEM, the last of which --ca-file can
// supply from a file, since a PEM is awkward on a command line. The file is
// the profile's own name unless --out says otherwise; --out - writes to
// standard output. Nothing with a placeholder in it is ever written: an
// unset setting is an error that names it.
func profileCommand(cfg app.Config, args []string) error {
	which := args[0]
	flags := flag.NewFlagSet("site profile "+which, flag.ContinueOnError)
	out := flags.String("out", "", "where to write the profile (default: its own name in the current directory; - for standard output)")
	caFile := flags.String("ca-file", "", "read the Gateway root certificate (PEM) from this file instead of GATEWAY_ROOT_CA_PEM")
	if err := flags.Parse(args[1:]); err != nil {
		return err
	}
	if flags.NArg() != 0 {
		return fmt.Errorf("%s", usage)
	}
	var (
		name string
		data []byte
		err  error
	)
	ca := cfg.GatewayRootCA
	if *caFile != "" {
		pemText, readErr := os.ReadFile(*caFile)
		if readErr != nil {
			return readErr
		}
		ca = string(pemText)
	}
	switch which {
	case "kids":
		name = profile.KidsFileName
		data, err = profile.Kids{DoHURL: cfg.KidsDoHURL, GatewayRootCA: ca}.Render()
		if errors.Is(err, profile.ErrNotConfigured) {
			return fmt.Errorf("%w: set KIDS_DOH_URL to the Kids location's DNS over HTTPS address and GATEWAY_ROOT_CA_PEM (or --ca-file) to the Gateway root certificate", err)
		}
	case "adult":
		name = profile.AdultFileName
		data, err = profile.Adult{DoHURL: cfg.AdultsDoHURL, GatewayRootCA: ca}.Render()
		if errors.Is(err, profile.ErrNotConfigured) {
			return fmt.Errorf("%w: set ADULTS_DOH_URL to the Adults location's DNS over HTTPS address and GATEWAY_ROOT_CA_PEM (or --ca-file) to the Gateway root certificate", err)
		}
	default:
		return fmt.Errorf("%s", usage)
	}
	if err != nil {
		return err
	}
	if *out == "" {
		*out = name
	}
	if *out == "-" {
		_, err = os.Stdout.Write(data)
		return err
	}
	if err := os.WriteFile(*out, data, 0o644); err != nil {
		return err
	}
	fmt.Printf("wrote %s (%d bytes)\n", *out, len(data))
	return nil
}

func wishCommand(ctx context.Context, cfg app.Config, args []string, out io.Writer) error {
	if len(args) < 1 || args[0] != "rekey" {
		return fmt.Errorf("%s", usage)
	}
	flags := flag.NewFlagSet("site wish rekey", flag.ContinueOnError)
	check := flags.Bool("check", false, "print what would move without writing, and exit 1 when anything would")
	if err := flags.Parse(args[1:]); err != nil {
		return err
	}
	if flags.NArg() != 0 {
		return fmt.Errorf("%s", usage)
	}
	buyerKey, err := app.WishBuyerKey(cfg)
	if err != nil {
		return err
	}
	if buyerKey == nil {
		return errors.New("site wish rekey needs WISH_PARAMETERS or WISH_BUYER_KEY")
	}
	st, err := app.NewStore(ctx, cfg)
	if err != nil {
		return err
	}
	return rekeyWishLists(ctx, st, buyerKey, *check, out)
}

func rekeyWishLists(ctx context.Context, st store.Store, buyerKey func(context.Context) (wish.Secret, error), check bool, out io.Writer) error {
	if buyerKey == nil {
		return errors.New("site wish rekey needs WISH_PARAMETERS or WISH_BUYER_KEY")
	}
	secret, err := buyerKey(ctx)
	if err != nil {
		return err
	}
	fixed := func(context.Context) (wish.Secret, error) { return secret, nil }
	all, err := st.ListMembers(ctx)
	if err != nil {
		return err
	}
	keys := make(map[string]string, len(all))
	for _, m := range all {
		b, err := wish.MemberBuyer(ctx, fixed, m)
		if err != nil {
			return err
		}
		keys[b.Old] = b.Key
	}
	res, err := st.RekeyWishLists(ctx, keys, !check)
	if err != nil {
		return err
	}
	if check {
		fmt.Fprintf(out, "lists read: %d\nlists to change: %d\nunits to move: %d\nholds to move: %d\nunknown units: %d\nunknown holds: %d\n",
			res.ListsRead, res.ListsChanged, res.UnitsMoved, res.HoldsMoved, res.UnknownUnits, res.UnknownHolds)
		if res.ListsChanged > 0 || res.UnitsMoved > 0 || res.HoldsMoved > 0 {
			return errRekeyNeeded
		}
		return nil
	}
	fmt.Fprintf(out, "lists read: %d\nlists changed: %d\nunits moved: %d\nholds moved: %d\nunknown units: %d\nunknown holds: %d\n",
		res.ListsRead, res.ListsChanged, res.UnitsMoved, res.HoldsMoved, res.UnknownUnits, res.UnknownHolds)
	return nil
}
