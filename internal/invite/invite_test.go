package invite

import (
	"strings"
	"testing"

	"github.com/CraigDevJohnson/the-lobby/internal/tools"
)

const base = "https://next.example.com"

// A Member with the Launcher and Foundry gets the whole email: how to sign
// in at this environment's address, their Tools from A to Z, each
// world's addresses, and how to join Foundry.
func TestTheInviteSaysHowToSignInAndWhatTheyCanOpen(t *testing.T) {
	worlds := []World{
		{Name: "Survival", JavaAddress: "survival.mc.example.com", BedrockAddress: "survival.mc.example.com", BedrockPort: 19132},
		{Name: "Creative", JavaAddress: "creative.mc.example.com", BedrockAddress: "creative.mc.example.com", BedrockPort: 19132},
	}
	got := New(base, "friend@example.com", []string{"minecraft", "foundry"}, worlds)
	want := `Craig has added you to The Lobby.

Sign in
1. Go to https://next.example.com and choose Sign in.
2. Enter friend@example.com.
3. Cloudflare emails you a one-time code. Enter it to finish.
You stay signed in on that device for up to 90 days.

Your Cabinets
- Foundry: https://next.example.com/foundry
- Let’s Plan Soccer: https://next.example.com/soccer
- Minecraft: https://next.example.com/minecraft

Minecraft
Start a world on the Minecraft page, then add it in Minecraft:
- Survival: survival.mc.example.com (Bedrock: port 19132)
- Creative: creative.mc.example.com (Bedrock: port 19132)
Craig adds your player name to the allowlist before you can join.

Foundry
Check that Foundry is up on its page, then choose Open Foundry and finish joining there.

Questions? Reply to this email.
`
	if got.Body != want {
		t.Errorf("body:\n%s\nwant:\n%s", got.Body, want)
	}
	if got.To != "friend@example.com" || got.Subject != "You're invited to The Lobby" {
		t.Errorf("to %q, subject %q", got.To, got.Subject)
	}
}

func TestInviteWithEveryGrantListsEachCabinetOnce(t *testing.T) {
	grants := []string{"wish", "minecraft-admin", "soccer", "foundry", "lobby-admin", "minecraft", "foundry-admin"}
	got := New(base, "all@example.test", grants, nil).Body
	want := `Your Cabinets
- Foundry: https://next.example.com/foundry (you can also start and stop it)
- Let’s Plan Soccer: https://next.example.com/soccer
- Minecraft: https://next.example.com/minecraft (you can also manage it on its Admin tab)
- Wish Lists: https://next.example.com/wish

Manage Lobby
Invite Members and choose their access: https://next.example.com/lobby/admin

Minecraft
`
	if !strings.Contains(got, want) || strings.Count(got, "\n- ") != 4 || !strings.Contains(got, "\nFoundry\n") {
		t.Errorf("invite with every grant:\n%s", got)
	}
}

func TestInviteWithoutPrivateCabinets(t *testing.T) {
	for _, c := range []struct {
		grants []string
		manage string
	}{
		{[]string{"soccer"}, ""},
		{nil, ""},
		{[]string{"lobby-admin"}, "\nManage Lobby\nInvite Members and choose their access: https://next.example.com/lobby/admin\n"},
		{[]string{"retired-tool", "foundry-admin", "minecraft-admin"}, ""},
	} {
		got := New(base, "player@example.test", c.grants, nil).Body
		want := "Your Cabinets\n- Let’s Plan Soccer: https://next.example.com/soccer\n" + c.manage + "\nQuestions? Reply to this email.\n"
		if !strings.HasSuffix(got, want) {
			t.Errorf("invite with %v:\n%s\nwant it to end:\n%s", c.grants, got, want)
		}
	}
}

func TestRetiredGamesLeaveNoJoiningInstructions(t *testing.T) {
	original := tools.All
	t.Cleanup(func() { tools.All = original })
	tools.All = []tools.Tool{{ID: "soccer", Kind: "cabinet", Name: "Let’s Plan Soccer", Path: "/soccer"}}

	got := New(base, "a@example.com", []string{"minecraft", "foundry"}, nil).Body
	if !strings.Contains(got, "Let’s Plan Soccer") || strings.Contains(got, "Minecraft") || strings.Contains(got, "Foundry") {
		t.Errorf("the invitation should list only the public Cabinet:\n%s", got)
	}
}

// Without the worlds' addresses, because the backend couldn't be read, the
// Minecraft section links to the Launcher, which shows them.
func TestTheInviteLinksToTheLauncherWithoutTheWorlds(t *testing.T) {
	got := New(base, "a@example.com", []string{"minecraft"}, nil).Body
	want := "Minecraft\nStart a world on the Minecraft page, then add it in Minecraft. The page shows each world’s address:\nhttps://next.example.com/minecraft\nCraig adds your player name to the allowlist before you can join.\n"
	if !strings.Contains(got, "\n- Minecraft: https://next.example.com/minecraft\n") || !strings.Contains(got, want) {
		t.Errorf("body:\n%s", got)
	}
}

// Each world says what a player adds: Java's address with a port only when
// it isn't the default, and Bedrock's port, with its own address when it
// differs or Java has none.
func TestEachWorldSaysWhatToAdd(t *testing.T) {
	for _, c := range []struct {
		world World
		want  string
	}{
		{World{JavaAddress: "mc.example.com", BedrockAddress: "mc.example.com", BedrockPort: 19132}, "mc.example.com (Bedrock: port 19132)"},
		{World{JavaAddress: "mc.example.com", JavaPort: 25566, BedrockAddress: "mc.example.com", BedrockPort: 19133}, "mc.example.com:25566 (Bedrock: port 19133)"},
		{World{JavaAddress: "java.example.com", BedrockAddress: "be.example.com", BedrockPort: 19132}, "java.example.com (Bedrock: be.example.com, port 19132)"},
		{World{JavaAddress: "java.example.com"}, "java.example.com"},
		{World{BedrockAddress: "be.example.com", BedrockPort: 19132}, "be.example.com, port 19132 (Bedrock)"},
	} {
		if got := c.world.join(); got != c.want {
			t.Errorf("%+v: %q, want %q", c.world, got, c.want)
		}
	}
}
