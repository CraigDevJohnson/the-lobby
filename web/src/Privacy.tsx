import type { ReactNode } from "react";
import { Robot } from "./Robot";

// The public privacy note (.impeccable/surfaces/route-privacy.md). It is the same page
// for Visitors and Members and is fully readable without JavaScript. It
// describes what the site does today, checked against the code (issue #5).
// Add to Google Calendar has its own topic (#52, ADR 0007), and so does Add
// to iCloud Calendar (ADR 0012), which covers its daily update (ADR 0015) and
// the emails when the league moves a game (ADR 0017) and when the update
// stops (ADR 0022). Cloudflare runs the filter in Family devices. The site
// supplies profiles for iPads and iPhones (#284). The Mac uses the agent
// alone (#407). Running the site lists what is counted in Let's Plan Soccer
// (internal/soccer/counted.go, #344).

// Where privacy questions and membership-removal requests go.
const CONTACT = "privacy@craigdevjohnson.com";

// The date of the last change to what the note says.
const UPDATED = { iso: "2026-12-31", label: "31 December 2026" };

type Topic = {
  id: string;
  title: string;
  keep: ReactNode;
  control: { title: string; body: ReactNode };
};

const TOPICS = [
  {
    id: "signing-in",
    title: "Signing in",
    keep: (
      <>
        <p>
          Craig invites each Member by email address. The Lobby keeps that address, which Cabinets the Member can
          use, and what admin access they have. It also keeps when Craig added them or last changed their access.
          When Craig adds a Member on the site, The Lobby emails them their invite from lobby@craigdevjohnson.com,
          through Fastmail, Craig’s email provider. Craig can send that invite again.
          When a Member turns on daily calendar updates, The Lobby emails them what changed when the league moves a
          game it tracks in their Google or iCloud calendar. It also emails them once if it turns those updates off
          because it can no longer use their connection. It sends no other email to that address.
        </p>
        <p>
          Cloudflare emails you a one-time code and sets a sign-in cookie of its own. The Lobby then sets a cookie
          holding a random code, not your address, and keeps a sign-in record with your address. You stay signed in
          for up to 90 days, renewed while you keep using the site. Craig can see the day you were last here and how
          many devices you’re signed in on, and can sign those devices out.
        </p>
        <p>
          The sign-in record also keeps when you signed in and the kind of device and browser, such as iPhone and
          Safari, as your browser describes itself. It keeps no model, version or device name. The record lasts as
          long as that sign-in does, up to 90 days after you last use it. <a href="/account">Your devices</a> lists
          each device you’re signed in on, with the day it signed in and the day each of the others was last used.
        </p>
      </>
    ),
    control: {
      title: "Signing out and leaving",
      body: (
        <>
          <p>
            Choosing Sign out in the header ends your sign-in to The Lobby in this browser and deletes its record.
            It also signs you out of Cloudflare Access, so you’ll need a new code to sign in again. Your other
            devices stay signed in to The Lobby. You stay a Member.
          </p>
          <p>
            On <a href="/account">Your devices</a>, you can sign out one or all of your other devices and stay
            signed in here. This ends only their sign-ins to The Lobby. Cloudflare Access may still let someone
            using one of those browsers sign back in without a code.
          </p>
          <p>
            The VIP Lobby remembers when you pause its lights, in that browser only. Signing out doesn’t clear it.
          </p>
          <p>
            You can ask for your membership to be removed. That deletes your Member record and ends your access at
            once. It also deletes your remembered teams, stops any existing Member link and deletes your Google and iCloud connections.
            Any sign-in records left stop
            working and are deleted later.
          </p>
          <p>
            Removing your membership takes you out of your Foundry group. If you’re the named writer, The Lobby
            deletes the shared draft. If you published the current card, The Lobby deletes it too.
          </p>
        </>
      ),
    },
  },
  {
    id: "wish-lists",
    title: "Wish Lists",
    keep: (
      <>
        <p>
          The Lobby keeps each list’s name and optional list notes, such as sizes or favorite colors. It also keeps
          each wish’s title, link, notes, tags, when it was added, and the address of its picture. Members with Wish
          Lists access can read all of these details. Your browser opens a product link only when you choose it.
        </p>
        <p>
          Craig manages lists for people who don’t sign in, and can choose Members to help edit each one. The Lobby
          keeps those editors’ email addresses with the list and shows them only to Craig. A managed list’s editors see
          each other by the names of their own wish lists.
        </p>
        <p>
          An editor can also add links to the person’s wish lists at other stores, such as an Amazon wish list. The
          Lobby keeps them on the list. Members with Wish Lists access, and anyone with an active share link, see each
          one as that store’s logo. Your browser opens a store’s list only when you choose its logo. The Lobby never
          asks those pages for anything and loads no picture from them.
        </p>
        <p>
          When a list editor saves a wish with a new or changed product link, The Lobby asks that page for a picture of
          the product. The request carries no cookie, and The Lobby adds nothing about you, the list, or the family.
          The site at the link sees the link as it was saved, with any tracking details a shop wrote into it, and
          when a program asked for the page. The Lobby keeps the picture’s address, not the picture, and the editor
          can remove it.
        </p>
        <p>
          When you open a list, your browser loads each picture from the site that hosts it. That site sees your
          internet address and how your browser describes itself, and your browser may send it a cookie that site set
          earlier, as with any picture on the web. It isn’t told which page showed the picture.
        </p>
        <p>
          Anyone with an active share link can see that list’s name, wishes, product links, pictures, tags, when each
          wish was added, and whether a wish was purchased. The link hides list notes and individual wish notes by
          default. The editor chooses separately whether to share each kind of note.
        </p>
        <p>
          If you open a product link for a wish you can mark purchased, this tab remembers the wish and when
          you opened it. If you return within two hours, it can ask whether you bought it. The Lobby can’t see
          what you do at the store.
        </p>
        <p>
          The Lobby keeps an identifier with each purchase mark so the shopper can undo it. For guests, a cookie
          identifies the browser. The cookie lasts up to a year and renews when you use a share link. For a signed-in
          shopper, the identifier is made from their membership and a secret The Lobby keeps apart from its records,
          so the records alone don't show who bought a gift. Craig runs the site and could work it out by using both.
          He doesn't look. Shoppers see the mark without the buyer’s identity. The recipient’s signed-in view hides purchase marks.
        </p>
        <p>
          A signed-in shopper can hold one unit of a wish for 24 hours. The Lobby keeps an identifier with the hold
          and the time it ends, so the shopper can release it or buy with it. Other shoppers and anyone with a share
          link see how many units are on hold and never who holds them. A hold that has ended keeps nothing, and The
          Lobby’s table removes its record within a few days. The recipient’s signed-in view hides holds.
        </p>
      </>
    ),
    control: {
      title: "Changing or removing a list",
      body: (
        <p>
          You can edit or remove your personal list. Only Craig can remove a managed list or choose its editors. If Craig
          takes away your Wish Lists access, your share link pauses, you can’t edit any list, and the family can still
          see yours. Contact Craig if you want it removed. Removing your membership deletes your personal list. If you
          helped edit a managed list, your email address stays with it until Craig next changes its editors or removes
          the list. Managed lists stay until Craig removes them. List editors can revoke or replace a share link at any
          time.
        </p>
      ),
    },
  },
  {
    id: "session-links",
    title: "Session links and downloads",
    keep: (
      <>
        <p>
          A Session link or a download saves no Teams. A Session link is the Team IDs you chose, written into the
          address, and carries nothing about you. A downloaded calendar file is made when you ask and isn’t kept.
        </p>
        <p>
          <strong>Share these teams</strong> makes a link to the page with the Team IDs you chose. It carries nothing
          about you either, and The Lobby keeps no copy.
        </p>
        <p>
          To show games, Let’s Plan Soccer sends the league only those Team IDs. Picking a calendar on the page only
          changes the steps it shows. A Session link or a download gives The Lobby no access to your calendar or your
          Google account.
        </p>
        <p>
          <strong>Add to Google Calendar</strong> under a Session link gives Google the link when you open it, as pasting
          it there does. <strong>Add to Outlook.com</strong> gives Microsoft the link and your Teams’ names.
        </p>
        <p>
          If you sign in or connect Google Calendar with Teams chosen, this tab remembers those Teams and which games
          you checked, so they’re there when you come back.
        </p>
      </>
    ),
    control: {
      title: "Sharing a link",
      body: (
        <>
          <p>
            Anyone who has a Session link can use it, and calendar apps fetch it without signing in. It doesn’t expire
            and can’t be switched off, so a link you’ve shared can’t be taken back.
          </p>
          <p>Removing a Team on the page changes only the next link or download you make.</p>
        </>
      ),
    },
  },
  {
    id: "my-calendar",
    title: "Remembered teams",
    keep: (
      <>
        <p>
          If Craig gives you Let’s Plan Soccer, The Lobby keeps the Teams you remember with your address.
        </p>
        <p>
          Let’s Plan Soccer checks those Team IDs with the league for a daily update, when you open The VIP Lobby or
          press <strong>Next games</strong> there, or when a calendar app fetches an existing Member link. When a Team moves to its next Session, The Lobby keeps
          the new Team ID and the one before it.
        </p>
      </>
    ),
    control: {
      title: "Existing Member links",
      body: (
        <>
          <p>
            If you already have a Member link, anyone who has it can see those Teams’ games without signing in.
            Choose Stop old Member link under Remembered teams to turn off that address.
          </p>
          <p>
            Forgetting a Team takes its games out of the link on the next fetch and stops future daily updates for
            that Team. Games already copied stay in your connected calendar.
          </p>
        </>
      ),
    },
  },
  {
    id: "google-calendar",
    title: "Add to Google Calendar",
    keep: (
      <>
        <p>
          If Craig gives you Let’s Plan Soccer, you can connect a Google account to add games to it. Google then lets The
          Lobby see your list of calendars and see and change events in all of them; Google doesn’t limit it to one
          calendar. The Lobby writes your checked games when you press Add. If you turn on daily updates, it also adds
          upcoming games for your remembered teams, moves games when the league changes their time or field, and emails
          you what changed. Both use the calendar you pick. If The Lobby can no longer use your Google sign-in, it turns
          daily updates off and emails you once.
        </p>
        <p>
          The Lobby keeps, with your address, your Google account’s address, the calendar you picked, and Google’s
          access for The Lobby, encrypted with a key kept apart from it. For daily updates it keeps your switch setting,
          event IDs and each tracked game’s time and field, and, if it turned them off, that it still has to email you.
          Let’s Plan Soccer sees only your Teams and games, never your Google account.
        </p>
      </>
    ),
    control: {
      title: "Disconnecting",
      body: (
        <>
          <p>Daily updates start off. Turn them off to stop scheduled writes and emails for this calendar.</p>
          <p>
            Disconnect ends The Lobby’s access at Google and deletes what it kept about your Google account. Games
            already added stay in your calendar; delete them there if you don’t want them.
          </p>
          <p>
            You can also remove The Lobby in your Google account’s third-party access settings. Removing your
            membership deletes the connection too.
          </p>
        </>
      ),
    },
  },
  {
    id: "icloud-calendar",
    title: "Add to iCloud Calendar",
    keep: (
      <>
        <p>
          If Craig gives you Let’s Plan Soccer, you can connect an iCloud account to add games to it. Apple has no
          sign-in screen for this, so you give The Lobby your Apple Account email and an app-specific password you make
          at Apple. Apple doesn’t limit that password to calendars or to The Lobby’s games: it also opens the other
          iCloud data outside apps can reach, such as mail and contacts.
        </p>
        <p>
          The Lobby uses it only to list your calendars and to add and update the games you add, in the calendar you
          pick, when you press Add. If you turn the daily update on, The Lobby also uses it once a day, whether or not
          you’re here, to add new games of your remembered teams to that calendar and to move a game there when the
          league moves it. It then emails you what changed, at the address you sign in to The Lobby with. If it can no
          longer use the password, it turns the daily update off and emails you once.
        </p>
        <p>
          The Lobby keeps, with your address, your Apple Account email, the calendar you picked, where Apple keeps your
          calendars, and the app-specific password, encrypted with a key kept apart from it. For the daily update it
          also keeps whether it’s on and a list of what it has added (game IDs and Team IDs, and each game’s time and
          field, no more), so it never adds a game twice and can tell when the league moves one. If it turned the update
          off, it also keeps that it still has to email you. It never asks for or keeps your Apple Account’s own
          password. Let’s Plan Soccer sees only your Teams and games, never your Apple Account.
        </p>
      </>
    ),
    control: {
      title: "The daily update and disconnecting",
      body: (
        <>
          <p>
            The daily update is off until you turn it on, and you can turn it off again. Off, The Lobby adds games
            only when you press Add, and sends no email about moved games. The list of what it added stays until you
            disconnect or change calendars.
          </p>
          <p>
            Disconnect deletes what The Lobby kept about your Apple Account, the password and that list included, which
            ends the daily update. Games already added stay in your calendar; delete them there if you don’t want them.
          </p>
          <p>
            The Lobby can’t end the password at Apple; only you can. Remove it at account.apple.com under Sign-In and
            Security, App-Specific Passwords, and it stops working everywhere at once. Removing your membership deletes
            the connection too.
          </p>
        </>
      ),
    },
  },
  {
    id: "game-servers",
    title: "Minecraft and Foundry",
    keep: (
      <>
        <p>
          The Minecraft page and Foundry pass your email address to the program that runs each game server. When a
          Member starts or stops a server, or keeps Foundry on, that program logs their address so Craig can see who
          asked. Other Members aren’t shown who it was.
        </p>
        <p>
          Minecraft Admin uses Java usernames and Bedrock gamertags to manage who can play. Craig adds your Foundry
          player name on the game server. The game servers keep their own lists, logs and backups.
        </p>
        <p>
          A Minecraft family goal can list the usernames of the players who contributed and their scores. Only a
          signed-in Member with Minecraft access can see those names, editions and scores, and only while the goal is
          active and its leaderboard is on. The Lobby saves the goal’s settings. It doesn’t save or log the rankings.
        </p>
        <p>
          A Foundry group can have a recap of its last game. The Lobby saves who is in the group, who writes its recap,
          the draft, the published card and who published it. Only the group’s writer and Foundry Admins, the Members
          who run Foundry, are shown the draft. They and the group’s players are shown the card.
        </p>
        <p>
          Craig and Foundry Admins choose the group and its writer. To do that, Foundry Admins see the email addresses
          of Members with Foundry access. Craig’s admin page says whether there is a draft or a card, without the words.
        </p>
        <p>
          The Foundry page can also show a group its party. The names, the one-line summaries and the portraits come
          from Foundry, where the players and the GM put them. The program that runs the Foundry server copies them
          when Foundry shuts down, and The Lobby shows that copy without keeping it. Only the group’s players and
          Foundry Admins see it. The Lobby keeps which campaign the group plays.
        </p>
      </>
    ),
    control: {
      title: "Your device and game accounts",
      body: (
        <>
          <p>
            The Minecraft page’s joining help remembers the device you pick, in that browser only. Signing out
            doesn’t clear it.
          </p>
          <p>
            The group’s writer and Foundry Admins can withdraw the card on the Foundry page. The Lobby then deletes the
            card and keeps the draft. If another writer is named, or none, the draft and the card are both deleted. The
            card is also deleted when the Member who published it can no longer write the recap.
          </p>
          <p>
            To have a character or a portrait removed from the Foundry page, change it in Foundry or ask whoever runs
            the game.
          </p>
          <p>
            Removing your membership doesn’t remove your Minecraft account or Foundry player name. Ask Craig for those
            too.
          </p>
        </>
      ),
    },
  },
  {
    id: "family-devices",
    title: "Family devices",
    keep: (
      <>
        <p>
          The kids’ iPads use the family’s web filter, which Cloudflare runs. The iPads send it the name of each
          website they look up, and it blocks adult, gambling and unsafe sites. It doesn’t see the pages they open or
          what they type.
        </p>
        <p>
          The iPads trust the family’s Cloudflare certificate so that a blocked site shows a page saying the family
          filter blocked it. Without it, a blocked site looks like a broken connection. The certificate is used for
          that page only. The filter doesn’t read the iPads’ other web traffic.
        </p>
        <p>
          Cloudflare logs each lookup: the website’s name, when it happened and whether it was blocked. It keeps that
          log for 24 hours. Craig, who runs the family’s Cloudflare account, can read it. The Lobby doesn’t get a copy.
        </p>
        <p>
          When Cloudflare’s app filters web traffic on the adults’ iPhones or Craig’s Mac, it can check secure
          websites. It logs the full address of each page it checks under the email address used to set up the app.
          On the Mac, that’s Craig’s email address. The filter skips some sites.
        </p>
      </>
    ),
    control: {
      title: "Asking about a blocked site",
      body: (
        <>
          <p>A kid who needs a blocked site, for school for instance, can ask a parent.</p>
          <p>
            The iPads’ profile can only be changed with Apple Configurator on a parent’s Mac. An adult can remove the
            Family iPhone profile from their own iPhone in Settings.
          </p>
        </>
      ),
    },
  },
] as const satisfies readonly Topic[];

export type PrivacyTopic = (typeof TOPICS)[number]["title"];

export function Privacy() {
  return (
    <div className="page">
      <header className="page-header">
        <div className="page-header-inner">
          <a className="identity identity-compact" href="/">
            The Lobby
          </a>
          <a className="page-back" href="/">
            Back to The Lobby
          </a>
        </div>
      </header>

      <main className="privacy-ground">
        <div className="privacy">
          <div className="privacy-opening">
            <h1 className="privacy-title">Privacy</h1>
            <p className="privacy-lead">How The Lobby uses information when you visit, sign in, and use its Cabinets.</p>
            <p className="privacy-visiting">
              <strong>Visiting</strong> Let’s Plan Soccer is open to everyone, with no sign-in needed.
            </p>
          </div>

          <div className="privacy-pairs">
            <div className="privacy-columns" aria-hidden="true">
              <span />
              <span>What we keep</span>
              <span>What you control</span>
            </div>

            {TOPICS.map((t) => (
              <section key={t.id} className="privacy-pair" aria-labelledby={t.id}>
                <h2 id={t.id} className="privacy-topic">
                  {t.title}
                </h2>
                <div className="privacy-keep">
                  <h3 className="privacy-side">What we keep</h3>
                  {t.keep}
                </div>
                <div className="privacy-control">
                  <h3 className="privacy-side">
                    <span className="visually-hidden">What you control: </span>
                    {t.control.title}
                  </h3>
                  {t.control.body}
                </div>
              </section>
            ))}
          </div>

          <section className="privacy-running" aria-labelledby="running-the-site">
            <h2 id="running-the-site" className="privacy-topic">
              Running the site
            </h2>
            <div className="privacy-running-body">
              <p>
                The Lobby runs on Amazon Web Services, with Cloudflare in front to deliver and protect it, so both handle
                your requests.
              </p>
              <p>
                Like most websites, it writes service logs. For each request that reaches it, they record when it
                happened, the address asked for (leaving out a Member link’s secret part), how your browser or calendar
                app describes itself, and whether it worked. If someone who isn’t a Member gets through Cloudflare’s sign-in, the address they used is logged.
              </p>
              <p>
                The logs are there to find and fix problems and to show who started or stopped a game server, or kept
                Foundry on. The site adds no analytics or tracking code to its pages.
              </p>
              <p>
                From these logs, The Lobby also counts how often each option of Let’s Plan Soccer is used. It counts
                downloads, new Session links, and which kind of calendar app fetches a Session link or a Member link. It
                counts connecting and disconnecting Google or iCloud Calendar, adding games there, and turning daily
                updates on or off. It counts remembering and forgetting Teams, and visits from a{" "}
                <strong>Share these teams</strong> link or from the notice that a Session has ended.
              </p>
              <p>
                The Lobby and its Cabinets keep these logs for 30 days. Only the totals are kept longer, for up to 15
                months, and they hold nothing about who. Cloudflare and Amazon Web Services may keep their own records of
                the requests they handle, under their own policies.
              </p>
              <p>
                The Lobby keeps recovery copies of its database for up to 35 days. Something deleted or changed there,
                such as a list, a share link or a removed Member’s calendar connections, can stay in those copies, and
                leaves them within 35 days.
              </p>
              <p>
                Craig uses a copy only to bring back a list lost by mistake and, if the whole database is lost, Member
                records. A copy is never used to bring back a removed Member’s own list, a share link, a sign-in or
                calendar access.
              </p>
            </div>
          </section>

          <section className="privacy-running" aria-labelledby="questions">
            <h2 id="questions" className="privacy-topic">
              Questions
            </h2>
            <div className="privacy-running-body">
              <p>
                To ask about this note or to have your membership removed, email{" "}
                <a href={`mailto:${CONTACT}`}>{CONTACT}</a>. There is no self-service form.
              </p>
              <p className="privacy-updated">
                Updated <time dateTime={UPDATED.iso}>{UPDATED.label}</time>
              </p>
            </div>
          </section>
        </div>
      </main>

      <footer className="page-footer">
        <div className="page-footer-inner">
          <Robot className="lobby-robot" />
          <a href="/">Back to The Lobby</a>
        </div>
      </footer>
    </div>
  );
}
