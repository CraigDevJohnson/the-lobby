# Family devices: the hands-on steps

The steps only Craig can do, in order, for the family's devices (#40). One section is for the second adult: [Allow a site for the kids](#allow-a-site-for-the-kids). The reasoning behind each decision is in #40 (Decisions already made, Facts checked) and in ADR 0009 and ADR 0010; this page does not restate it. The [page access list](../infra/README.md#the-family-devices-page) lives in S3. The separate device enrollment list stays in Zero Trust's private inputs.

## 1. What exists where

| Piece | Where | What it does |
|---|---|---|
| The family Gateway configuration | `infra/zero-trust` (ADR 0009) | The Kids and Adults DNS locations and their policies, device enrollment for the two adults, the Gateway root certificate, the kids' block page, the Do Not Inspect policies, and the inspection switch. Applied by hand, twice: everything first, then `inspect_https = true` after step 4. |
| The kids' allows | `infra/zero-trust/kids_allows.tf` makes them; the second adult edits them in the Zero Trust dashboard | The **Kids allowed** list, for good, and the policy **Kids: allow for an hour**, which turns itself off. See [Allow a site for the kids](#allow-a-site-for-the-kids). |
| [The Owner's Mac](#the-owners-mac) | `infra/zero-trust/owner_mac.tf`, the Cloudflare One Client and `~/.zshenv` | The Owner's device profile and the Mac's development bypass list and policy. The agent installs the certificate. |
| The family devices page | `/admin` on the site (ADR 0010): `https://craigdevjohnson.com/admin` in production, `https://dev.craigdevjohnson.com/admin` on dev | Lists the two profiles with their install steps and serves the files, behind a Cloudflare Access application for the two adults. Its settings are the Zero Trust root's outputs, carried into GitHub as `KIDS_DOH_URL`, `ADULTS_DOH_URL` and `GATEWAY_ROOT_CA_PEM`. Dev and production each have their own Access application. Both read the same private list at plan time (ADR 0020). |
| The profiles | `internal/profile`; `site profile kids` and `site profile adult`, or `task profiles` | The same two files the page serves, written on the Mac from the same three settings in the environment. The page's copy is the canonical one. |

For the iPads and iPhones, first [set up the family Gateway](../infra/README.md#the-family-gateway-configuration) and deploy the site with its outputs. Step 5 turns on inspection. To replace just the Mac, go straight to [The Owner's Mac](#the-owners-mac).

## 2. Before the iPads

Check [Ask to Buy in Family Sharing](https://support.apple.com/en-us/105055) for each child. The kids profile leaves app installation on (`allowAppInstallation` stays true). Family Sharing sends a parent the approval requests for eligible downloads. The profile cannot turn those requests on.

## 3. Each iPad

Look for the [supervision message at the top of Settings](https://support.apple.com/en-us/102291). If **Family iPad** is already installed, see [Reinstalling or updating a profile](#6-reinstalling-or-updating-a-profile). Otherwise, if the iPad is already supervised, go to step 6.

**Stop before downloading if the iPad is unsupervised.** The filter locks require supervision. Safari can refuse the profile with an invalid `ProhibitDisablement` value. Setting up supervision **erases the iPad**. Check the backup first. You need a cable and Apple Configurator, the device setup app for Mac (version 2.21 needs macOS 15.7 or later).

The order matters. Up to iPadOS 26 a backup can carry whether the iPad was supervised, so restoring the iPad's own backup, from iCloud as well as from the Mac, can bring the unsupervised state back. From iPadOS 27, Apple says, a backup no longer holds the supervision status. So the iPad is updated before it is backed up.

1. Update the iPad to iPadOS 27 (Settings › General › Software Update). If it cannot run 27, set it up as new in step 3.5 instead of restoring.
2. Once it is on 27, back it up: Settings › the Apple Account › iCloud › iCloud Backup › Back Up Now.
3. Erase it: Settings › General › Transfer or Reset iPad › Erase All Content and Settings, with the iPad's passcode and its Apple Account password. Leave it on "Hello" and connect it to the Mac.
4. In Apple Configurator, select the iPad and choose Prepare. Manual Configuration, with Supervise devices on and "Allow devices to pair with other computers" off. "Do not enroll in Device Management". Skip the Managed Apple Account sign-in. A new organization with only its name filled in, and "Generate a new supervision identity"; the second iPad takes the same organization. Skip no Setup Assistant panes, so the restore choice still appears.
5. Set the iPad up again: "Set Up Without Another Device", then "From iCloud Backup" on the Transfer Your Apps & Data screen, and the backup from step 3.2. Never restore from a backup on the Mac: Configurator's restore leaves a supervised device unsupervised, and the Finder's can.
6. Check for "This iPad is supervised" at the top of Settings. Check Find My and iCloud Backup before installing. The profile blocks account changes, erasing the iPad from Settings, deleting apps, adding VPN configurations, iCloud Private Relay and installing more profiles by hand. It locks the family's DNS filter, limits adult websites in Safari and prevents removal on the iPad. It also adds the Gateway root certificate, so a blocked site shows [the family's block page](#the-kids-block-page).
7. On the Mac, open `https://craigdevjohnson.com/admin` and sign in as an adult. Choose **Download iPad profile**. In Configurator, select the iPad and choose **Add**, then **Profiles**. Choose `kids-ipad.mobileconfig`. Configurator [trusts the profile's certificate](https://support.apple.com/en-us/102390) as it installs it. For a first installation you can also [use Safari on the iPad](#install-with-safari), and then turn on full trust for the Cloudflare Gateway certificate by hand, as in step 4.3. Check for **Family iPad** under **VPN & Device Management**. Before handing the iPad back, [sign out of Cloudflare Access](https://developers.cloudflare.com/cloudflare-one/access-controls/access-settings/session-management/#log-out-as-a-user) on the iPad if you signed in there. This ends the Access sign-in across applications.
8. In Configurator, Settings › Organizations › the organization › the Gear button › Export Organization. Keep the file and its password somewhere other than the Mac: with pairing to other computers off, another Mac needs this organization before it can manage these iPads.

A supervised iPad is not protected by Activation Lock unless a device management service allows it, and none does here.

The steps were checked on 2026-11-18 against Apple's Configurator guide for version 2.21 and its Platform Deployment guide ("Back up managed Apple devices", "About Apple device supervision", "Activation Lock"). Both iPads were supervised and given the profile that day.

### Install with Safari

1. Open `https://craigdevjohnson.com/admin` in Safari on the device. If you're on a computer, choose **Copy page link** and send the page address to that device. Sign in as an adult.
2. Choose **Download iPad profile** or **Download iPhone profile** and tap **Allow**.
3. In Settings, tap **Profile Downloaded**. [Apple removes an uninstalled download after eight minutes](https://support.apple.com/en-us/102400). If it expires, download it again.
4. Look for **Family iPad** or **Family iPhone**. Tap **Install**. Enter the device passcode if asked. Read the warning, tap **Install** again and confirm. Tap **Done**.
5. In Settings, open **General**, then **VPN & Device Management**. Check that the matching profile is installed. Follow the [verification checklist](#verification-checklist) after the device's remaining steps.

## 4. Each iPhone

1. Install the Cloudflare One Agent from the App Store (the WARP client's current name). Open it, choose the Zero Trust login, team name `craigdevjohnson`, and sign in with the one-time code sent to the adult's address.
2. [Install with Safari](#install-with-safari) on the iPhone. In the **Family iPhone** profile details, check the subject name on the Cloudflare Gateway root certificate.
3. Open **Settings**, **General**, **About**, then **Certificate Trust Settings**. [Turn on full trust](https://support.apple.com/en-us/102390) only for the root certificate with that name. If the name matches, confirm with **Continue**. If you cannot match the name, stop and check with Craig.

A profile installed by hand applies on cellular as well as Wi-Fi, which an MDM-pushed one would not.

## 5. Only after step 4 on both iPhones

The second apply of the Zero Trust root, with `inspect_https = true` in `infra/zero-trust/zero-trust.auto.tfvars`. The wizard sets it, plans, asks, applies and reads the result back:

```sh
infra/zero-trust/wizard.sh inspect
```

By hand it is the same as setting the line and running `task infra:zero-trust:plan` (the plan changes the Gateway settings and the device settings only) and `task infra:zero-trust:apply`.

`lock_client = true` and another apply (`infra/zero-trust/wizard.sh lock`) lock the switch and prevent leaving the organisation on the default device profile. The Owner's devices use their own profile.

## The Owner's Mac

The Mac runs the Cloudflare One Client, installed as `/Applications/Cloudflare WARP.app` and enrolled in `craigdevjohnson`. The version checked here was `warp-cli 2026.9.3927.0`. The Mac needs no configuration profile from `/admin` and no device management file.

On 2026-12-29 the Mac was still in **DNS only** mode. `warp-cli settings` showed `DnsOverHttps`. Gateway handled lookups but the Mac's web traffic went directly to the internet. [#455](https://github.com/CraigDevJohnson/the-lobby/issues/455) covers the [three imports and apply](../infra/README.md#the-family-gateway-configuration), the switch to **Traffic and DNS** and the first checks in the full tunnel.

### What the Mac depends on

- **Craig's Profile** matches the Owner's enrollment address, so it covers his Mac and iPhone. It defaults to a full tunnel over MASQUE. The switch stays locked on, but the Owner can change modes. Leave the 16 Split Tunnel exclusions and 14 fallback domains as they are.
- **Install CA to system certificate store** lets the agent install the Gateway root in the System keychain. The agent also saves it as `/Library/Application Support/Cloudflare/installed_certs/<certificate id>.pem`. The shell settings below let tools use a copy in Homebrew's certificate bundle.
- **Dev TLS Inspection Bypass** holds the domains of apps and development tools that break under inspection. Edit the list only in the dashboard. **Do Not Inspect dev and non-keychain apps** applies the list to both iPhones too until #455 limits it to macOS.

In the full tunnel, Gateway logs the full addresses of inspected pages under the Owner's email address. [Do Not Inspect](https://developers.cloudflare.com/cloudflare-one/traffic-controls/http-policies/#do-not-inspect) skips HTTP logging for matching requests. The site's name can still appear in the DNS log.

### Set up a Mac

Use these steps on a replacement Mac with Apple silicon and Homebrew's standard prefix, `/opt/homebrew`.

1. Download the Cloudflare One Client for macOS from [Cloudflare's download page](https://developers.cloudflare.com/cloudflare-one/team-and-resources/devices/cloudflare-one-client/download/#macos) and install it.
2. If asked, [allow the network extension](https://developers.cloudflare.com/cloudflare-one/team-and-resources/devices/cloudflare-one-client/deployment/mdm-deployment/macos-network-extension/) in **System Settings › General › Login Items & Extensions › Network Extensions**. Allow the VPN configuration if macOS prompts you. A standard installation may skip both prompts.
3. Open the client and choose **Zero Trust security**. If it opens in the menu bar instead, choose the gear, then **Preferences › Account › Login with Cloudflare Zero Trust**. Enter the team name `craigdevjohnson` and the one-time code emailed to the Owner. Let the browser open the client. If websites fail while you set up trust, use `warp-cli mode doh` until step 9.
4. Allow up to ten minutes for the certificate to arrive. Open **Keychain Access › System › Certificates**. Find **Gateway CA - Cloudflare Managed G1** followed by the family account ID. Check the ID before trusting it. On macOS Big Sur and later the agent cannot grant trust itself. If the certificate is not already trusted for all users, open it and set **Trust › When using this certificate › Always Trust**. Close the window and confirm the change.
5. Install [Homebrew](https://brew.sh) if the Mac doesn't have it.
6. Build Homebrew's certificate file. It takes a certificate from the keychain only if macOS trusts it, so do step 4 first.

   ```sh
   brew install ca-certificates
   brew postinstall ca-certificates
   ```

   Check that the bundle includes the Gateway certificate. A count of `0` means you should recheck trust before continuing.

   ```sh
   openssl crl2pkcs7 -nocrl -certfile /opt/homebrew/etc/ca-certificates/cert.pem | openssl pkcs7 -print_certs -noout | grep -c "Gateway CA - Cloudflare Managed G1"
   ```

7. Add the following block to `~/.zshenv` and open a new terminal.

   ```sh
   _cfca=/opt/homebrew/etc/ca-certificates/cert.pem
   if [ -f "$_cfca" ]; then
     export NODE_EXTRA_CA_CERTS="$_cfca"
     export AWS_CA_BUNDLE="$_cfca"
     export SSL_CERT_FILE="$_cfca"
     export REQUESTS_CA_BUNDLE="$_cfca"
   fi
   export NODE_USE_SYSTEM_CA=1
   export UV_SYSTEM_CERTS=1
   unset _cfca
   ```

8. If Docker Desktop is running, restart it.
9. Choose **Traffic and DNS** in the agent's menu or run `warp-cli mode warp+doh`. Check that `warp-cli settings` shows `WarpWithDnsOverHttps`.
10. Run the Mac's part of the [verification checklist](#verification-checklist).

### Where each tool gets its certificates

The bundle below is `/opt/homebrew/etc/ca-certificates/cert.pem`. Programs launched from zsh inherit its settings. Apps opened from the Dock or Finder may use different settings.

| Tool | Where it checks trust | What supplies the Gateway root |
|---|---|---|
| [Homebrew curl](https://github.com/Homebrew/homebrew-core/blob/HEAD/Formula/c/curl.rb) | OpenSSL with [Apple SecTrust](https://curl.se/docs/sslcerts.html). A CA file can replace native trust. | `SSL_CERT_FILE` points to the bundle. |
| System curl (`/usr/bin/curl`) | This Mac's build uses LibreSSL and Secure Transport. [Apple's build can also use system trust](https://daniel.haxx.se/blog/2024/03/08/the-apple-curl-security-incident-12604/) when a CA file is set. | The System keychain and the root in the bundle cover both paths. |
| [Git over HTTPS](https://git-scm.com/docs/git-config#Documentation/git-config.txt-httpsslCAInfo) | Apple's Git on this Mac links to the system libcurl. `http.sslCAInfo` or `GIT_SSL_CAINFO` can select a different file. | Expect the keychain with the system library. This path is unconfirmed until the Git check in #455. |
| [Go](https://pkg.go.dev/crypto/x509#SystemCertPool) | By default Go 1.27 uses `SSL_CERT_FILE` when set. Earlier [compatibility defaults](https://go.dev/doc/godebug#default) use macOS verification. | The bundle for this site's Go version, the keychain for older defaults. |
| [Node](https://nodejs.org/api/cli.html#node_use_system_ca1) | Node adds `NODE_EXTRA_CA_CERTS` to its own roots at startup. `NODE_USE_SYSTEM_CA=1` adds system trust in Node 22.19 and 24.6 or later. | The bundle and the keychain. Restart running processes. |
| [npm](https://docs.npmjs.com/cli/v11/using-npm/config/#cafile) | Node's trust settings unless npm specifies its own `ca` or `cafile`. | Expect Node's roots. Registry trust is unconfirmed until the npm check in #455. |
| Python [Requests](https://requests.readthedocs.io/en/latest/user/advanced/#ssl-cert-verification) | Usually `certifi`. `REQUESTS_CA_BUNDLE` selects a different file. | The bundle. |
| Python [`ssl`](https://docs.python.org/3/library/ssl.html#ssl.get_default_verify_paths) | The [OpenSSL default paths](https://docs.openssl.org/master/man3/SSL_CTX_load_verify_locations/), including `SSL_CERT_FILE`. | The bundle for clients using those defaults. |
| [uv](https://docs.astral.sh/uv/concepts/authentication/certificates/) | `UV_SYSTEM_CERTS=1` requests system trust. `SSL_CERT_FILE` takes priority. | The bundle. |
| [AWS CLI](https://docs.aws.amazon.com/cli/latest/userguide/cli-configure-envvars.html) | `AWS_CA_BUNDLE` overrides the profile's `ca_bundle`. An explicit `--ca-bundle` wins over both. | The bundle. |
| [Docker Desktop image pulls](https://docs.docker.com/desktop/troubleshoot-and-support/faqs/macfaqs/) | Docker Desktop copies trusted Mac certificates on startup. | Restart Docker Desktop after changing keychain trust. |
| [Programs in a container](https://docs.docker.com/engine/network/ca-certs/#add-certificates-to-images) | The image's own trust store. Neither the Mac's keychain nor the zsh block carries over automatically. | Add the public root to the container's trust store or the app's own store if needed. |

### When a tool breaks

An error such as "unable to get local issuer certificate" can mean the tool doesn't trust the Gateway root. Check the failing host, replacing `example.com` in this command.

```sh
curl -sv https://example.com -o /dev/null 2>&1 | grep issuer
```

If the issuer names **Gateway CA - Cloudflare Managed G1**, Gateway inspected that connection. A different issuer or no result doesn't confirm an inspection problem. Check the host and the tool's trust settings before making an exception.

1. Check the tool's row above. For a terminal command, run `echo "$SSL_CERT_FILE"` in that shell. If the bundle is missing or stale, rebuild it as described below. Restart the tool and retry.
2. If inspection still breaks the tool, open **Zero Trust › Reusable components › Lists** in the [dashboard](https://dash.cloudflare.com/). Choose **Edit** on **Dev TLS Inspection Bypass**. Enter just the affected hostname in **Add entry**, choose **Add**, then **Save**. Its subdomains are exempt too, so choose the narrowest name that works.
3. For temporary relief, choose **DNS only** in the agent's menu or run `warp-cli mode doh`. This stops all web inspection on the Mac. Once the tool works, return to **Traffic and DNS** with `warp-cli mode warp+doh` and check again.

### If the Gateway certificate is replaced

Homebrew's [`ca-certificates` formula](https://github.com/Homebrew/homebrew-core/blob/HEAD/Formula/c/ca-certificates.rb) rebuilds `cert.pem` from trusted System keychain certificates and Mozilla roots on install or update. A keychain change alone doesn't rebuild it. Once the new root arrives, check trust as in step 4, run [`brew postinstall ca-certificates`](https://docs.brew.sh/Manpage#postinstall-post_install-installed_formula-) and repeat the bundle check in step 6. Restart Docker Desktop and other tools that load certificates at startup.

Checked on 2026-12-29 against the linked tool references, `warp-cli mode --help`, and Cloudflare's guides to [enrollment](https://developers.cloudflare.com/cloudflare-one/team-and-resources/devices/cloudflare-one-client/deployment/manual-deployment/), [client modes](https://developers.cloudflare.com/cloudflare-one/team-and-resources/devices/cloudflare-one-client/configure/modes/), [agent-installed certificates](https://developers.cloudflare.com/cloudflare-one/team-and-resources/devices/user-side-certificates/automated-deployment/), [application trust](https://developers.cloudflare.com/cloudflare-one/team-and-resources/devices/user-side-certificates/manual-deployment/#5-add-the-certificate-to-applications), [lists](https://developers.cloudflare.com/cloudflare-one/reusable-components/lists/) and [Gateway logs](https://developers.cloudflare.com/cloudflare-one/insights/logs/dashboard-logs/gateway-logs/). The installation prompts and full tunnel still need a device check.

## 6. Reinstalling or updating a profile

Installing a new copy replaces the old one. On an iPhone repeat steps 4.2 and 4.3. On an iPad the profile prevents manual installation of more profiles and blocks its own removal. To update it, connect the iPad to the Mac and add the new file in Configurator. Configurator reports the installed profile's version with its name (`cfgutil get configurationProfiles` prints `Family iPad v3`): the kids' profile is version 3 since it turned iCloud Private Relay off (#404), and the adults' is version 1. A lower number means the device still has an older copy. After an update to the kids' profile, restart the iPad: a Private Relay session that is already running goes on until then.

If the Gateway root certificate is ever replaced, both profiles carry the old one until they are reinstalled. Put the new `GATEWAY_ROOT_CA_PEM` in GitHub, deploy, and reinstall on every device. The Mac has [steps of its own](#if-the-gateway-certificate-is-replaced).

Erasing an iPad removes supervision as well, so section 3 starts again. With the profile on, the iPad cannot be erased from its own Settings; Configurator does it (Actions › Advanced › Erase All Content and Settings).

## Allow a site for the kids

A site the kids need is blocked, and you want to let it through. You can do it from your phone, for good or for an hour. It works on the kids' iPads only.

You need the site's domain, which looks like `example.com`. Leave out `https://` and anything after the next slash. `example.com` covers `www.example.com` too.

Don't allow a search engine or YouTube this way. An allowed site skips the rest of the kids' filter, so SafeSearch or YouTube's Restricted Mode would stop working on it. Only allow a site you know, because the block on harmful sites is skipped too.

### For good

1. Sign in at `https://dash.cloudflare.com` and open **Zero Trust**.
2. Open **Reusable components**, then **Lists**.
3. Find **Kids allowed** and choose **Edit**.
4. Type the domain in **Add entry**, choose **Add**, then **Save**.

Give it a few minutes, then try the site on the iPad. To take a site back, delete it from the same list and save.

### For an hour

1. Sign in at `https://dash.cloudflare.com` and open **Zero Trust**.
2. Open **Traffic controls**, then **Firewall policies**, then **DNS**.
3. Find **Kids: allow for an hour** and choose **Edit**. Replace the domain that is there with the one you want. Leave the rest as it is, and choose **Save policy**.
4. Select the policy and choose **Reset policy duration**. That turns it on for 60 minutes.

If you don't see **Reset policy duration**, choose **Edit** again. Turn the policy on, turn on **Policy duration**, choose **Duration** as the input method, enter 60 minutes and save.

It turns itself off when the hour is up, and you don't have to do anything. The iPad can keep the site for up to five more minutes. The hour runs by the clock: turning the policy off and on again doesn't make it longer. It holds one site at a time, so the next one replaces it.

Your login is for this list and this policy only. It isn't meant to open the logs or any other policy. If it does, tell Craig.

### Craig, once: the invite

The **Kids allowed** list and both allow policies went live on 2026-12-25. You can send the invite without an apply. [Issue #460](https://github.com/CraigDevJohnson/the-lobby/issues/460) tracks the invite and first run.

The dashboard's invite labels still need to be checked. The steps below give the account API names and the names in Cloudflare's docs.

1. In the Cloudflare dashboard, open **Manage Account**, then **Members**, and choose **Invite Members**. Enter the second adult's address.
2. Add a permission policy with the resource-scoped **Zero Trust Lists Admin** role (**Individual Gateway lists** in the docs). Under **Scope**, choose **Specific resources**. Set **Resource type** to **Gateway lists** and pick **Kids allowed**.
3. Add a permission policy with the resource-scoped **Zero Trust Gateway Policies Admin** role (**Individual Gateway policies** in the docs). The account-level role has the same name and covers all Gateway policies. Pick the role that lets you choose **Specific resources**. Set **Resource type** to **Gateway policies** and pick **Kids: allow for an hour**.
4. If the account doesn't offer these roles, give **Zero Trust Account Lists Admin** instead. It covers every Gateway and Access list and no policy, so the second adult can then allow a site for good, and the hour stays with you. The account offered both scoped roles on 2026-12-27, so you should be able to use them.
5. The comment in `infra/zero-trust/kids_allows.tf` records the planned roles. Update it only if #460 ends with different roles.

Give no role that can read Gateway logs. The adults' logs show full URLs.

Treat these four checks as unverified until #460 closes. Use the second adult's phone and a kids' iPad for the first run.

- [ ] A domain added to **Kids allowed** opens on the iPad within a few minutes.
- [ ] **Kids: allow for an hour**, turned on for one domain, opens it at once. About an hour later, plus up to five minutes, it is blocked again with nobody acting.
- [ ] The second adult's login can use **Reset policy duration**. Cloudflare's pages don't say whether a resource-scoped role can.
- [ ] That login cannot open the Gateway logs or any other policy.

If the second adult's login cannot run the one-hour allow, the hour stays with the Owner without granting a wider role.

The menu and permission instructions were checked on 2026-12-27 against Cloudflare's pages on [lists](https://developers.cloudflare.com/cloudflare-one/reusable-components/lists/), [timed DNS policies](https://developers.cloudflare.com/cloudflare-one/traffic-controls/dns-policies/timed-policies/), [granular permissions](https://developers.cloudflare.com/cloudflare-one/traffic-controls/granular-permissions/), [roles](https://developers.cloudflare.com/fundamentals/manage-members/roles/) and the [maximum DNS TTL](https://developers.cloudflare.com/cloudflare-one/traffic-controls/dns-policies/maximum-dns-ttl/). The account role names came from the account's API on 2026-12-27.

## The kids' block page

A site the family filter blocks on an iPad shows a page that says "This site is blocked by the family filter. Ask a parent if you need it for school.", with the policy's reason (#284). Three things make it: the block page in the Gateway settings, `block_page_enabled` and a reason on the kids' two block policies (`infra/zero-trust`), and the Gateway root certificate in the kids' profile, which lets Safari accept the page. The iPads send nothing through the Gateway proxy, so the certificate lets nothing on them be inspected. The adults' policy shows no block page.

Keep the block page logo on [GitHub](https://raw.githubusercontent.com/CraigDevJohnson/the-lobby/main/web/public/icon-512.png) (#406). Cloudflare's Hotlink Protection blocks the image when the block page loads it from The Lobby. Using GitHub keeps that protection in place. If you move or rename `web/public/icon-512.png` on `main`, update the logo URL in Zero Trust under Reusable components > Custom pages > Gateway block page. A missing logo doesn't affect blocking.

For iPads that got their profile before #284, in this order:

1. Deploy the site, then download the new `kids-ipad.mobileconfig` on the Mac and add it to each iPad in Configurator (section 6). Nothing changes on the iPad yet.
2. Run `task infra:zero-trust:plan` and read it. It should change the Gateway settings' block page and the two kids' block policies, and nothing else. The page's logo and background colour stay as the dashboard has them; Cloudflare needs both set. Then `task infra:zero-trust:apply`.
3. On one iPad, run the two Safari checks in the [verification checklist](#verification-checklist).

Applied the other way round, a blocked site shows a certificate warning until the iPad has the new profile. The site stays blocked either way.

### iCloud Private Relay

With Private Relay on, Safari opens a site through Apple's relay whenever its lookup gets an address. The block page's answer is an address, so Safari opened the real site that the filter had blocked. The iPad's lookups still appear as blocked in the Gateway DNS log, and other apps stay blocked. Two things turn Relay off for the kids:

- The kids' profile turns it off on a supervised iPad. An iPad that got its profile before this needs the profile again (section 6), and then a restart: on both iPads Safari kept opening blocked sites through the Relay session it already had, until the iPad was restarted.
- The policy "Family kids: block iCloud Private Relay" (`infra/zero-trust`) stops the Kids location from resolving [the two names Apple gives](https://developer.apple.com/support/prepare-your-network-for-icloud-private-relay/) for turning Relay off on a network. It shows no block page, because that answer would be an address too. It is meant for an iPad that is not supervised, and it is not proven yet: Apple asks for a "no such name" or an empty answer, and Gateway answers a block with `0.0.0.0`. After the apply, run the check below on an iPad without the profile's restriction. If Relay stays on, only supervision and the profile turn it off.

To check an iPad, open `https://www.cloudflare.com/cdn-cgi/trace` in Safari there and on a Mac on the same Wi-Fi. A different `ip=` line on the iPad that changes when the page reloads means Relay is still on.

## Verification checklist

On an iPad:

- `https://1.1.1.1/help` reports DNS over HTTPS in use.
- Settings shows "This iPad is supervised" under the Search field.
- Settings › General › VPN & Device Management › the profile shows no Remove button.
- A VPN app from the App Store cannot add a VPN configuration.
- In Safari, a gambling site shows the family's block page with no certificate warning. A warning means the certificate is not trusted: reinstall the profile with Configurator. The real site means [iCloud Private Relay](#icloud-private-relay) is on.
- In Safari, an ordinary site still loads.
- Settings › General › Transfer or Reset iPad › Erase All Content and Settings is greyed out.
- Zero Trust › Insights › Logs › DNS shows the iPad's queries under the Kids location.

On an iPhone:

- With the agent on, Zero Trust › Insights › Logs › HTTP shows full URLs under the adult's identity, and Safari shows the Cloudflare-issued certificate on an inspected site (tap the padlock).
- With the agent off, queries appear under the Adults location. This also confirms the plan's assumption that iOS sets the DNS profile aside while the tunnel is up and uses it again when it is not.

Check the Owner's Mac in **Traffic and DNS** mode during [#455](https://github.com/CraigDevJohnson/the-lobby/issues/455).

- [ ] `curl -s https://www.cloudflare.com/cdn-cgi/trace | grep -E '^(warp|gateway)='` prints `warp=on` and `gateway=on`. In DNS only mode both are `off`.
- [ ] On an inspected site outside the bypass list, the [issuer check](#when-a-tool-breaks) names **Gateway CA - Cloudflare Managed G1**.
- [ ] On a site in **Dev TLS Inspection Bypass**, the same check names the site's real issuer.
- [ ] **Zero Trust › Insights › Logs › HTTP** shows the inspected requests under the Owner's email address with the full web addresses.
- [ ] Make one HTTPS request with each tool in [the table](#where-each-tool-gets-its-certificates) to a host outside the bypass list. Check for certificate errors. Include Git and npm, both curls, a Docker image pull and a request inside a container.

And the deploy's own proof, which the smoke test checks on every deploy: `/admin` and the profile routes redirect to Access without a token, and with one the two headers are right (`Content-Type: application/x-apple-aspen-config`, `Content-Disposition: attachment`).

## What this page leaves out

The option analysis and the MDM comparison are in #40. An app allow-list waits for an MDM; nothing here depends on one.
