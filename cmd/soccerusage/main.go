// Command soccerusage prints how often each counted option of Let's Plan
// Soccer was used (#344), from the totals that CloudWatch keeps. It reads AWS
// and changes nothing. `task soccer:usage` runs it.
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"log"
	"os"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/config"
	"github.com/aws/aws-sdk-go-v2/service/cloudwatch"
	"github.com/aws/aws-sdk-go-v2/service/cloudwatch/types"

	"github.com/CraigDevJohnson/the-lobby/internal/soccer"
)

const (
	dateLayout = "2006-01-02"
	dateShown  = "2 January 2006"
	// CloudWatch keeps an hourly total for 455 days. The first day asked for
	// must lie wholly inside them, or its total would come out short.
	oldestDay = 454
)

// notCounted and limits stand under the totals, and in docs/pipeline.md.
var (
	notCounted = []string{
		"Which calendar a downloaded file was for.",
		"A press of Share these teams. A visit from the link it makes is counted.",
		"Open Google Calendar and Open Outlook on the web. They send the site nothing.",
		"Add to Google Calendar and Add to Outlook.com under a Session link. One that works shows as a fetch by that app.",
		"Which button made a new Session link, Copy Session link or Open in Apple Calendar.",
		"Another copy of a Session link the page has already made.",
		"Stop old Member link.",
		"An add that wrote no game, and any other request that failed.",
	}
	limits = []string{
		"A fetch is not a person. A calendar app fetches the same link again and again.",
		"The calendar app is told by the name it gives. One the site does not know counts as other.",
		"Some Team link visits are message apps making a preview of the link.",
		"Opening the same address again counts again. That includes a reload, a bookmark, and a Member who signs in from a Team link.",
		"The daily updates themselves are not counted, only turning them on or off.",
		"A total holds nothing from before the counting reached the site, and CloudWatch keeps it for 455 days.",
	}
)

func main() {
	log.SetFlags(0)
	ctx := context.Background()
	cfg, err := config.LoadDefaultConfig(ctx, config.WithRegion("us-west-2"))
	if err != nil {
		log.Fatal(err)
	}
	if err := run(ctx, cloudwatch.NewFromConfig(cfg), os.Args[1:], time.Now(), os.Stdout); err != nil {
		log.Fatal(err)
	}
}

func run(ctx context.Context, api cloudwatch.GetMetricDataAPIClient, args []string, now time.Time, out io.Writer) error {
	p, err := parse(args, now)
	if err != nil {
		return err
	}
	totals, err := read(ctx, api, p)
	if err != nil {
		return err
	}
	write(out, p, totals)
	return nil
}

// period is the environment and the days to add up. first and last are both
// counted, and each is the midnight that starts its day in Boise.
type period struct {
	env         string
	first, last time.Time
}

func parse(args []string, now time.Time) (period, error) {
	boise, err := time.LoadLocation("America/Boise")
	if err != nil {
		return period{}, err
	}
	flags := flag.NewFlagSet("soccerusage", flag.ContinueOnError)
	env := flags.String("env", "prod", "the site to read: dev or prod")
	from := flags.String("from", "", "the first day, such as 2027-01-31 (default: 30 days up to the last)")
	to := flags.String("to", "", "the last day (default: today in Boise)")
	if err := flags.Parse(args); err != nil {
		return period{}, err
	}
	if flags.NArg() > 0 {
		return period{}, fmt.Errorf("unexpected %q", flags.Arg(0))
	}
	if *env != "dev" && *env != "prod" {
		return period{}, fmt.Errorf("the environment is dev or prod, not %q", *env)
	}
	y, m, d := now.In(boise).Date()
	today := time.Date(y, m, d, 0, 0, 0, 0, boise)
	day := func(text string, unset time.Time) (time.Time, error) {
		if text == "" {
			return unset, nil
		}
		t, err := time.ParseInLocation(dateLayout, text, boise)
		if err != nil {
			return t, fmt.Errorf("%q is not a day such as 2027-01-31", text)
		}
		return t, nil
	}
	last, err := day(*to, today)
	if err != nil {
		return period{}, err
	}
	first, err := day(*from, last.AddDate(0, 0, -29))
	if err != nil {
		return period{}, err
	}
	if first.After(last) {
		return period{}, fmt.Errorf("the first day, %s, is after the last, %s", first.Format(dateShown), last.Format(dateShown))
	}
	if oldest := today.AddDate(0, 0, -oldestDay); first.Before(oldest) {
		return period{}, fmt.Errorf("CloudWatch keeps these totals for 455 days, so the first day can't be before %s", oldest.Format(dateShown))
	}
	return period{*env, first, last}, nil
}

// use is one metric: an option, and the calendar app when it is a fetch.
type use struct {
	option soccer.Option
	client soccer.Client
}

// queries names every metric the site can write, because CloudWatch stops
// listing one that had no data for two weeks. uses says which query is which.
func queries(env string) (asked []types.MetricDataQuery, uses map[string]use) {
	uses = map[string]use{}
	for _, c := range soccer.CountedOptions {
		for _, client := range c.Clients {
			id := fmt.Sprintf("m%d", len(asked))
			uses[id] = use{c.Option, client}
			asked = append(asked, types.MetricDataQuery{
				Id: aws.String(id),
				MetricStat: &types.MetricStat{
					Metric: &types.Metric{
						Namespace:  aws.String("Lobby/Site/" + env),
						MetricName: aws.String("SoccerCounted"),
						Dimensions: []types.Dimension{
							{Name: aws.String("option"), Value: aws.String(string(c.Option))},
							{Name: aws.String("client"), Value: aws.String(string(client))},
						},
					},
					// The longest-kept totals are hourly, and a Boise day
					// starts on the hour.
					Period: aws.Int32(3600),
					Stat:   aws.String("Sum"),
				},
			})
		}
	}
	return asked, uses
}

// read adds up each metric over the period. An answer that isn't complete is
// an error, so that a 0 always means that nobody used the option.
func read(ctx context.Context, api cloudwatch.GetMetricDataAPIClient, p period) (map[use]int, error) {
	asked, uses := queries(p.env)
	totals, status := map[use]int{}, map[string]types.StatusCode{}
	pages := cloudwatch.NewGetMetricDataPaginator(api, &cloudwatch.GetMetricDataInput{
		MetricDataQueries: asked,
		StartTime:         aws.Time(p.first),
		EndTime:           aws.Time(p.last.AddDate(0, 0, 1)),
	})
	for pages.HasMorePages() {
		page, err := pages.NextPage(ctx)
		if err != nil {
			return nil, fmt.Errorf("read the totals from CloudWatch: %w", err)
		}
		for _, r := range page.MetricDataResults {
			id := aws.ToString(r.Id)
			status[id] = r.StatusCode
			for _, v := range r.Values {
				totals[uses[id]] += int(v)
			}
		}
	}
	for id := range uses {
		if status[id] != types.StatusCodeComplete {
			return nil, errors.New("CloudWatch did not answer for every option; run this again")
		}
	}
	return totals, nil
}

func write(out io.Writer, p period, totals map[use]int) {
	fmt.Fprintf(out, "How often each calendar option of Let's Plan Soccer was used on %s,\n", p.env)
	fmt.Fprintf(out, "%s to %s, in Boise time.\n\n", p.first.Format(dateShown), p.last.Format(dateShown))
	for _, c := range soccer.CountedOptions {
		sum := 0
		for _, client := range c.Clients {
			sum += totals[use{c.Option, client}]
		}
		fmt.Fprintf(out, "%6d  %-18s  %s\n", sum, c.Option, c.Use)
		if len(c.Clients) == 1 {
			continue
		}
		for _, client := range c.Clients {
			fmt.Fprintf(out, "%6s  %6d  %s\n", "", totals[use{c.Option, client}], client)
		}
	}
	list := func(title string, lines []string) {
		fmt.Fprintf(out, "\n%s\n", title)
		for _, line := range lines {
			fmt.Fprintf(out, "- %s\n", line)
		}
	}
	list("Not counted:", notCounted)
	list("Before you compare the totals:", limits)
}
