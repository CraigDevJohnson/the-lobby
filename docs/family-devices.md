# Family devices: the hands-on steps

The steps only Craig can do, in order, for the family's devices (#40). The reasoning behind each decision is in #40 (Decisions already made, Facts checked) and in ADR 0009 and ADR 0010; this page does not restate it. It names no person and no address: those live in GitHub's secrets and in gitignored `tfvars` files.

## 1. What exists where

| Piece | Where | What it does |
|---|---|---|
| The family Gateway configuration | `infra/zero-trust` (ADR 0009) | The Kids and Adults DNS locations and their policies, device enrollment for the two adults, the Gateway root certificate, the Do Not Inspect policies, and the inspection switch. Applied by hand, twice: everything first, then `inspect_https = true` after step 4. |
| The family devices page | `/admin` on the site (ADR 0010): `https://craigdevjohnson.com/admin` in production, `https://dev.craigdevjohnson.com/admin` on dev | Lists the two profiles with their install steps and serves the files, behind a Cloudflare Access application for the two adults. Its settings are the Zero Trust root's outputs, carried into GitHub as `KIDS_DOH_URL`, `ADULTS_DOH_URL` and `GATEWAY_ROOT_CA_PEM`, with the adults' list as `ADMIN_EMAILS_DEV` and `ADMIN_EMAILS_PROD` (secrets, apart from the certificate; `docs/pipeline.md`). The page is live once a deploy has run with those set. |
| The profiles | `internal/profile`; `site profile kids` and `site profile adult`, or `task profiles` | The same two files the page serves, written on the Mac from the same three settings in the environment. The page's copy is the canonical one. |

Everything in this page happens after the Zero Trust root's first apply and a deploy with those set; `infra/zero-trust/wizard.sh`, run on the Mac from a checkout of main, does both. The second apply (step 5) comes last.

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
6. Check for "This iPad is supervised" at the top of Settings. Check Find My and iCloud Backup before installing. The profile blocks account changes, erasing the iPad from Settings, deleting apps, adding VPN configurations and installing more profiles by hand. It locks the family's DNS filter, limits adult websites in Safari and prevents removal on the iPad.
7. On the Mac, open `https://craigdevjohnson.com/admin` and sign in as an adult. Choose **Download iPad profile**. In Configurator, select the iPad and choose **Add**, then **Profiles**. Choose `kids-ipad.mobileconfig`. For a first installation you can also [use Safari on the iPad](#install-with-safari). Check for **Family iPad** under **VPN & Device Management**. Before handing the iPad back, [sign out of Cloudflare Access](https://developers.cloudflare.com/cloudflare-one/access-controls/access-settings/session-management/#log-out-as-a-user) on the iPad if you signed in there. This ends the Access sign-in across applications.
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

Optionally, later, `lock_client = true` in the same file and another apply (`infra/zero-trust/wizard.sh lock`): the agent's switch is locked and an enrolled phone cannot leave the organisation ("Lock device client switch" in Cloudflare's words).

## 6. Reinstalling or updating a profile

Installing a new copy replaces the old one. On an iPhone repeat steps 4.2 and 4.3. On an iPad the profile prevents manual installation of more profiles and blocks its own removal. To update it, connect the iPad to the Mac and add the new file in Configurator.

Erasing an iPad removes supervision as well, so section 3 starts again. With the profile on, the iPad cannot be erased from its own Settings; Configurator does it (Actions › Advanced › Erase All Content and Settings).

## Verification checklist

On an iPad:

- `https://1.1.1.1/help` reports DNS over HTTPS in use.
- Settings shows "This iPad is supervised" under the Search field.
- Settings › General › VPN & Device Management › the profile shows no Remove button.
- A VPN app from the App Store cannot add a VPN configuration.
- In Safari, check that a site the family filter blocks stays blocked.
- Settings › General › Transfer or Reset iPad › Erase All Content and Settings is greyed out.
- Zero Trust › Insights › Logs › DNS shows the iPad's queries under the Kids location.

On an iPhone:

- With the agent on, Zero Trust › Insights › Logs › HTTP shows full URLs under the adult's identity, and Safari shows the Cloudflare-issued certificate on an inspected site (tap the padlock).
- With the agent off, queries appear under the Adults location. This also confirms the plan's assumption that iOS sets the DNS profile aside while the tunnel is up and uses it again when it is not.

And the deploy's own proof, which the smoke test checks on every deploy: `/admin` and the profile routes redirect to Access without a token, and with one the two headers are right (`Content-Type: application/x-apple-aspen-config`, `Content-Disposition: attachment`).

## What this page leaves out

The option analysis and the MDM comparison are in #40. An app allow-list waits for an MDM; nothing here depends on one.
