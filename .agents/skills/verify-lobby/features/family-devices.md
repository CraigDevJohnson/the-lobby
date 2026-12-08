# Family devices

The family devices page at `/admin` lets an adult download the two configuration profiles for the family's devices, the Kids iPad and the Adult iPhone, and read how to install each. The Owner can write the same two files from the command line. Until the profiles are configured, the page says so and the files are refused.

## Sub-features

- `devices-page` shows the page with a part for each device, its summary, its install steps and its download link.
- `devices-ready` says `Both profiles are ready to install.` once the page has asked the server.
- `devices-download-kids` downloads `kids-ipad.mobileconfig`, a profile that parses and carries the Kids DNS address.
- `devices-download-adult` downloads `adult-iphone.mobileconfig`, a profile that parses and carries the Adults DNS address and the Gateway certificate the site was given.
- `devices-owner-command` writes the same two files with `site profile kids` and `site profile adult`.
- `devices-unknown-file` answers 404 for a profile name the site does not serve.
- `devices-not-configured` says the profiles are not configured, marks both links, and refuses the files and the Owner command, when the settings are unset.

## How to get to it (user POV)

- Open `/admin`. On the deployed site Cloudflare Access asks an adult to sign in first. A plain launch serves the page without that check.
- Choose `Download kids-ipad.mobileconfig` or `Download adult-iphone.mobileconfig` on the page.
- Open a profile's address directly: `/admin/profiles/kids-ipad.mobileconfig` or `/admin/profiles/adult-iphone.mobileconfig`.
- Run `site profile kids` or `site profile adult` on a computer.

## Driving it with lobby-verify

Preconditions:

- A run from a plain `launch` is up and `lobby-verify doctor` exits 0. Its `device profiles` line reads `configured with invented values`.
- The Kids DNS address is `https://verify-kids.cloudflare-gateway.com/dns-query` and the Adults one is `https://verify-adults.cloudflare-gateway.com/dns-query`. Both are invented.
- The certificate is a throwaway made at launch, with the subject `CN=verify-lobby stand-in Gateway root`. Launch keeps it as `gateway-root.crt` in the run's evidence folder.
- `plutil` is on this computer. It comes with macOS. Elsewhere, skip the four commands that use `plutil` and the `cmp` that reads what the last of them wrote, and say so. `openssl` and `base64` are here too: a launch with profiles already needs `openssl`.

- **Open.** Go to the page. Run `lobby-verify browser open /admin`. The requests line shows `200 GET /admin` and `200 GET /api/devices/profiles`. Check the page with `lobby-verify browser expect --role heading --name "Family devices" --title "Family devices · The Lobby" --url /admin`, `lobby-verify browser expect --role region --name "Kids iPad"` and `lobby-verify browser expect --role region --name "Adult iPhone"`.
- **Ready.** Run `lobby-verify browser expect --role status --text "Both profiles are ready to install."`, then `lobby-verify browser expect --role link --name "Download kids-ipad.mobileconfig" --in "region=Kids iPad" --state enabled` and `lobby-verify browser expect --role link --name "Download adult-iphone.mobileconfig" --in "region=Adult iPhone" --state enabled`.
- **Control.** Nothing has been downloaded yet. Run `lobby-verify file downloads/kids-ipad.mobileconfig --missing` and `lobby-verify file downloads/adult-iphone.mobileconfig --missing`. They pass only before the first downloads of the run.
- **Download the kids profile.** Choose the Kids iPad's link. Run `lobby-verify browser click --role link --name "Download kids-ipad.mobileconfig" --download`. The output names the file the site gave, `kids-ipad.mobileconfig`, and where it was saved. The page stays on `/admin`.
- **Check the kids file.** It is a profile and it points at the Kids DNS address. Run `plutil -lint "$(lobby-verify where)/downloads/kids-ipad.mobileconfig"`, `lobby-verify file downloads/kids-ipad.mobileconfig --match "https://verify-kids.cloudflare-gateway.com/dns-query"` and `lobby-verify file downloads/kids-ipad.mobileconfig --match "com.craigdevjohnson.family.kids-ipad"`.
- **Download the adult profile.** Run `lobby-verify browser click --role link --name "Download adult-iphone.mobileconfig" --download`.
- **Check the adult file.** It is a profile and it points at the Adults DNS address. Run `plutil -lint "$(lobby-verify where)/downloads/adult-iphone.mobileconfig"` and `lobby-verify file downloads/adult-iphone.mobileconfig --match "https://verify-adults.cloudflare-gateway.com/dns-query"`.
- **Check its certificate.** The adult profile carries a certificate, and it is the one this launch gave the site. Take it out of the profile and read its subject: `plutil -extract PayloadContent.0.PayloadContent raw -o - "$(lobby-verify where)/downloads/adult-iphone.mobileconfig" | base64 -d | openssl x509 -inform der -noout -subject -nameopt RFC2253 | tee /dev/stderr | grep -c "CN=verify-lobby stand-in Gateway root"`. Then compare it, letter for letter, with the certificate launch kept. Write it to a file with `plutil -extract PayloadContent.0.PayloadContent raw -o - "$(lobby-verify where)/downloads/adult-iphone.mobileconfig" | tr -d '\n' > "$(lobby-verify where)/adult-certificate.txt"`, then run `grep -v CERTIFICATE "$(lobby-verify where)/gateway-root.crt" | tr -d '\n' | cmp - "$(lobby-verify where)/adult-certificate.txt"`.
- **Direct address.** Ask for a file as a device's browser does. Run `lobby-verify http GET /admin/profiles/kids-ipad.mobileconfig --expect-status 200 --expect-header "Content-Type: application/x-apple-aspen-config" --expect-header "Content-Disposition: attachment; filename=kids-ipad.mobileconfig" --save kids-ipad.mobileconfig`. The two headers it checks are the type Apple gives a configuration profile and the name the file is saved under. The body is the file the click downloaded: `cmp "$(lobby-verify where)/downloads/kids-ipad.mobileconfig" "$(lobby-verify where)/http/kids-ipad.mobileconfig"`.
- **Owner command.** Write both files from the command line. Run `lobby-verify cli -- site profile kids` and `lobby-verify cli -- site profile adult`. Each prints `wrote` and the file's name. They are the files the page served: `cmp "$(lobby-verify where)/downloads/kids-ipad.mobileconfig" "$(lobby-verify where)/cli/kids-ipad.mobileconfig"` and `cmp "$(lobby-verify where)/downloads/adult-iphone.mobileconfig" "$(lobby-verify where)/cli/adult-iphone.mobileconfig"`.
- **Unknown file.** Run `lobby-verify http GET /admin/profiles/other.mobileconfig --expect-status 404`.
- **Not configured.** This state needs a run of its own, without the settings. Run `lobby-verify launch --no-profiles`. If it exits 1, leave out the rest of this step, its cleanup too: commands still go to the first run, and the cleanup would stop it. Run `lobby-verify doctor`. Its `run` line gives the id that `launch` just printed and its `device profiles` line reads `not configured, as launched`, so commands now reach the new run. The server says the same: `lobby-verify http GET /api/devices/profiles --expect-status 503 --expect-body '"code":"not_configured"'`. If that check fails with `got 200`, commands are reaching a run that has the settings: leave out the rest of this step, and read its last two sentences. Run `lobby-verify browser open /admin`. Check the notice and the marked links with `lobby-verify browser expect --role status --text "The profiles aren't configured yet"`, `lobby-verify browser expect --role link --name "Download kids-ipad.mobileconfig" --state disabled` and `lobby-verify browser expect --role link --name "Download adult-iphone.mobileconfig" --state disabled`. The server refuses a file and the command: `lobby-verify http GET /admin/profiles/kids-ipad.mobileconfig --expect-status 503 --expect-body '"code":"not_configured"'` and `lobby-verify cli --expect-exit 1 -- site profile kids`, whose error names `KIDS_DOH_URL`. End that run with `lobby-verify cleanup`. Its last line names the run that commands with no run named go to now: the first run again, when no other run was launched since. If you name your run with `--run` or `LOBBY_VERIFY_RUN`, name the new run instead on every command of this step, the cleanup too. `launch` prints the new id and the option to use.
- **Proof.** For a download, report the click's saved files, the downloaded file and the checks that read it. For `devices-download-adult`, add the two certificate checks. For `devices-owner-command`, report the two `cmp` results.

## Gotchas

- The Access application in front of `/admin` exists only on the deployed site. A plain launch serves the page to anyone. [Family devices behind Access](./family-devices-access.md) covers the site's side of it, against a stand-in. Who the real one lets in is not covered. The Deploy workflow's `.github/scripts/smoke.sh` checks that on the deployed site.
- The DNS addresses and the certificate are stand-ins. The recipe proves that the site renders and serves the profiles from its settings. It does not prove that a device accepts them or that the real filter works. Installing on a real iPad or iPhone is Craig's to do.
- The adult file changes with every launch, because the throwaway certificate does. Compare files within one run only. The kids file is the same in every run.
- Every launch's throwaway certificate has the same subject, so the subject check alone passes for any of them. The letter-for-letter check against `gateway-root.crt` is the one that ties the profile to this launch.
- The certificate checks read the first payload of the adult profile, `PayloadContent.0`. If `plutil` finds no value there, the site has ordered the payloads another way: look for the payload whose `PayloadType` is `com.apple.security.root`, and report the change.
- A second download of the same name replaces the first file under `downloads/`. The Control step holds only before the run's first download.
- A click on a download link without `--download` saves nothing.
- With `--no-profiles` a download link is marked disabled and clicking it keeps the browser on `/admin`. Opening the profile's address directly still answers with the server's `not_configured` page.
- `site profile` writes into the folder it runs in. `lobby-verify cli` runs it in an empty scratch folder and keeps the file in the `cli/` folder of the run's evidence.
