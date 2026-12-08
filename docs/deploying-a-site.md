# Deploying a site of its own

A site of its own is a private repository and a small machine. The repository holds the site's
content and one workflow; the machine runs a proxy and the site. Both use only what this repository
publishes: a released version, [`infra/setup-machine.sh`](../infra/setup-machine.sh) and
[`infra/site-deploy.yml`](../infra/site-deploy.yml). [ADR 7](adr/0007-hosting-and-delivery.md) has
the reasons and says how this differs from the demo's delivery.

## What is needed

- **A VM with Ubuntu 26.04** and a public address, x64 or ARM, with or without user data at its
  provider. 1 vCPU, 1 GB of memory and 20 GB of disk are enough; "The machine's size" below has the
  figures.
- **A host name** with an A record on the machine's address, and an AAAA record only if the machine
  answers on IPv6. With a proxying DNS service the record must go straight to the machine: the
  certificate is fetched over port 80.
- **A private repository on GitHub** for the site.
- **A Beds24 token and a Stripe key** for the site's accounts, set up as
  [setting up booking](setting-up-booking.md) describes, or the simulator until there are.

## From an empty machine to a live site

1. **Make the deploy key,** on a workstation, for this machine alone and without a passphrase:
   `ssh-keygen -t ed25519 -f site-deploy -N '' -C site-deploy`.
2. **Fill in the machine's script.** In a copy of `infra/setup-machine.sh`, replace
   `REPLACE_WITH_THE_DEPLOY_PUBLIC_KEY` by the content of `site-deploy.pub` and
   `REPLACE_WITH_AN_EMAIL_ADDRESS` by a real address for the Let's Encrypt account. Without a valid
   address no certificate is issued, and the script stops before it changes anything while either
   value is left as it is.
3. **Set up the VM** with that script, in one of two ways. If the provider has a firewall of its
   own, open the ports 22, 80 and 443 there too.
   - **As user data,** where the provider takes it: paste the script in when the VM is created. The
     set-up takes a few minutes after the first start; `cloud-init status --wait` on the machine
     ends when it is through.
   - **Over SSH,** where it does not: copy the script to the running VM and run it there as the
     image's admin user, `sudo bash setup-machine.sh`. The SSH session stays open while the firewall
     is switched on.

   `sudo docker ps` then shows the proxy. The script can run again on the same machine: it changes
   nothing that is already set up, and leaves the proxy's files alone once they exist.

4. **Point the host name at the machine** and wait until it resolves.
5. **Pin the machine's host key.** `ssh-keyscan <address>` prints it. Compare its fingerprint
   (`ssh-keyscan <address> | ssh-keygen -lf -`) with the one in the provider's console log of the
   first start, then keep the output for the variable `DEPLOY_KNOWN_HOSTS`.
6. **Set up the repository.** Put the site's content into the folder `content/` of the repository,
   as [`content.md`](content.md) describes it. Copy `infra/site-deploy.yml` from the release's tag
   to `.github/workflows/deploy.yml`, set `VERSION` in it to the release the site is built from, and
   on an ARM machine change `runs-on` to `ubuntu-24.04-arm`. Create the environment `site` with the
   secrets and variables below.
7. **Push to `main`.** The run builds the image, deploys it and ends green when the site answers 200
   at its address. The first request makes the proxy fetch the certificate, which can take a minute.

## The repository's settings

All in the environment `site` (Settings, Environments).

<!-- prettier-ignore -->
| Kind | Name | Content |
|---|---|---|
| Secret | `DEPLOY_SSH_PRIVATE_KEY` | The content of the private key file from step 1. |
| Secret | `BEDS24_REFRESH_TOKEN` | The Beds24 refresh token, which an invite code from Beds24's control panel gives once at `GET /authentication/setup` (header `code`). The site takes its access tokens from it. The invite code needs the scopes `read:inventory` and `read:properties` for the listings and `write:bookings`, `write:bookings-personal` and `write:bookings-financial` for the booking step, and Beds24's IP allowlist limited to the machine's address, as the token can change any booking (ADR 18). A refresh token lives while it is used within 30 days, so a site stopped for longer needs a new one. Not needed while `SIM_IMAGE` is set. It must not contain a `$`: Compose reads the settings file and would take it for a variable. |
| Secret | `STRIPE_KEY` | The Stripe account's restricted key, with write access to Checkout Sessions and nothing else (ADR 18); the booking step creates a session with it, on which the guest pays. A test key (`rk_test_…`) takes no real payments, so a site under test books with it until Stripe has approved the account. Not needed while `SIM_IMAGE` is set: the site then pays on the simulator's checkout page. Like the token, it must not contain a `$`. |
| Secret | `SITE_PASSWORD` | Optional. The site then answers only with this password, under any user name, as a site under test should. It holds only letters, digits, `-` and `_`, or the run stops before it deploys, and it needs release `0.2.0` or later. The deployment's check then expects 401 without it and 200 with it. |
| Secret | `BEDS24_WEBHOOK_SECRET` | Optional. The secret Beds24's booking webhook sends, so that a booking made in Beds24's control panel or on its booking page shows on the site within seconds ([setting up booking](setting-up-booking.md), ADR 25). Make it long and random, such as the 64 characters `openssl rand -hex 32` writes: whoever knows it can make the site ask Beds24 again at will. It holds only letters, digits, `-` and `_`, or the run stops before it deploys, and it needs release `1.1.0` or later. Not used while `SIM_IMAGE` is set. |
| Secret | `SMTP_URL` | Optional, with `ALERT_TO`: the SMTP address with a login that opens no guest mail, as "Alerts to the host" below describes. Like the token, it must not contain a `$`. |
| Variable | `DEPLOY_HOST` | The machine's address or name, as SSH reaches it. |
| Variable | `DEPLOY_KNOWN_HOSTS` | The output of `ssh-keyscan` from step 5, for the same address or name as `DEPLOY_HOST`. |
| Variable | `APP_DOMAIN` | The site's host name, the one `url` in the content's `site.json` names. |
| Variable | `INDEXED` | `true` opens the site to search engines. Anything else, or no variable, keeps them out with an `X-Robots-Tag` header on every answer; `robots.txt` and the sitemap are served either way. |
| Variable | `ALERT_TO` | Optional, with `SMTP_URL`: the address that failures the host must act on are mailed to. The run stops when only one of the two is set. |
| Variable | `SIM_IMAGE` | Optional. A simulator image, of the release in `VERSION`, for example `ghcr.io/vik-koch/beds24-direct-booking-sim:1.0.0`: the site then runs against the simulator and needs no token, and the simulator's checkout page is served under `/simulated-checkout/` on the site's domain. The published image is built for x64. |

## What a deployment does

The run checks out the site's repository and the release beside it, builds the image on the runner
and pushes it to the site repository's own registry, tagged with the commit. It then logs the
machine in to the registry with the run's own token, calls the release's `scripts/deploy.sh` and
logs the machine out again. The script copies `compose.yml` and the settings to `/srv/site`, pulls
and starts the image, removes the site's older images from the machine and checks the address. A
failure at any step ends the run red, with what runs on the machine and the command that reads the
site's log there, which stays on the machine; the version that ran before keeps running if the new
image cannot be pulled.

Only the head of `main` is deployed: a run for an older commit, also one that is started again
later, ends without deploying.

## A new release, and going back

- **A new release:** change `VERSION` in the workflow file and push. When the release notes name a
  change to the workflow or its settings, first change the settings, then copy the workflow from the
  new release's tag again, with `VERSION` and `runs-on` as before. When they name a change to the
  content's shape, change the content in the same push: a release that moves keys brings a script
  that moves them, run once from a checkout of its tag with Node 24.15 or later, after `npm ci`
  there, such as `node scripts/migrate-360.mjs <the site's content folder>`.
- **Going back:** revert the commit on the site's `main` and push. The workflow file holds the
  release and the repository the content, so a commit is the whole state of the site, and a revert
  rebuilds and deploys the earlier one. Nothing is rolled back by itself, not even the environment's
  settings: before reverting across a release that changed them, set them back as the earlier
  release needs them, such as `BEDS24_TOKEN` or `SIM_IMAGE` before 0.8.0.
- **By hand, when GitHub cannot be used:** the same script runs from a workstation with the release
  checked out, `scripts/deploy.sh <host> <settings file>`, with a settings file as
  [`.env.example`](../.env.example) describes it. The machine keeps the image it runs, so a restart
  of the machine or of Docker needs no registry.

## Fresh map data

A site with a map can take its map data afresh every week
([ADR 15](adr/0015-map-data-in-a-weekly-pull-request.md)), with release `0.4.0` or later:

1. **Copy the template** `infra/site-map-data.yml` to `.github/workflows/map-data.yml`. It runs the
   map scripts of the release that `deploy.yml` names in `VERSION`, so the data always fits the
   site's build. It needs no secrets or variables.
2. **Let workflows open pull requests:** Settings, Actions, General, "Allow GitHub Actions to create
   and approve pull requests".

Every Monday, and when started by hand under Actions, the run takes the tiles, the walking routes
and the lifts afresh. When something changed, it opens a pull request from the branch `map-data`, or
updates the one that is open, naming the tiles' build and each changed route and lift. The data
passes the content build's checks first, or the run fails without a pull request. Merging it deploys
the site. A run that finds nothing new opens nothing, and closes a pull request still open. The
branch belongs to the workflow: a commit added to it by hand is gone after the next run.

## Alerts to the host

Some failures leave the site up while booking stops, a page loses its weeks or prices, or a booking
needs settling by hand. The server logs them, and with `SMTP_URL` and `ALERT_TO` set it also mails
them to the host ([ADR 22](adr/0022-alerts-to-the-host-by-e-mail.md)). A mail says what happened and
what to do, in English. One about a booking names no booking, as its ID could be traced to the
guest: the log's line below the message names it, with Stripe's payment ID and amount where a
payment is concerned, and the error at hand. Read it with `docker compose logs web` in `/srv/site`
on the machine.

1. **Take an SMTP login that opens no guest mail:** a mailbox of its own for the alerts, for example
   at the provider the business's mail is with, or a sending service's send-only key. Never the
   login of a mailbox that guests write to.
2. **Make sure the provider may send for the sender's domain.** The sender is the login where it is
   an address, as a mailbox's is, and otherwise `alerts@` the host name of the site's `url`. A
   mailbox at the business's provider usually needs nothing more; a sending service gives DNS
   records, usually SPF, DKIM and DMARC. A name that already sends mail keeps one SPF record, with
   the service added to it.
3. **Set the secret `SMTP_URL`** to `smtps://<login>:<password>@<host>:465`, with a character such
   as `@` or `/` in the login or password written percent-encoded (`%40`, `%2F`), and the variable
   `ALERT_TO` to the host's address. Then deploy.
4. **Check the site's privacy policy:** it names the server's log as holding a booking's number,
   never a guest's name or contact details. The mail holds neither, so its provider need not be
   named for the alerts.

Closing booking before going live, as [setting up booking](setting-up-booking.md#going-live)
describes, sends the first mail: the check that alerts arrive.

**Every alert,** as the mail's subject begins. A failure the site can see end is mailed and logged
when it begins, when its message changes and when it ends; the error at hand is only logged. One the
site cannot follow, as it reads no booking, is mailed and logged each time it happens. A restart
tells a failure that still stands once more. A mail that cannot be sent is logged as such and not
tried again. The timer tries a session for 23.5 hours and then hands it to the host; from then on
neither the timer nor the guest's return writes for it, so that nothing crosses what the host does
by hand.

**After an outage of more than a day,** the timer no longer finds the sessions that ended while the
site was down, nor one a guest started just before it and paid during it. In Beds24, look at every
booking made through the API that is still `new`, made from the day before the outage until the site
was back. Check its payment in Stripe first: a paid one is settled as the alert "the timer has
stopped trying to settle it" says, one whose session is still open is left alone, as its guest may
be paying, and only an unpaid one whose session has expired is cancelled.

<!-- prettier-ignore -->
| The mail begins | It ends with | What to do |
|---|---|---|
| Beds24 refuses the site's refresh token | Beds24 takes the site's refresh token again | Nothing can be booked: set a new `BEDS24_REFRESH_TOKEN` (see the table above) and deploy. |
| Property 1: … booking closed, one line per cause | Property 1: booking open again | Change the Beds24 setting it names ([setting up booking](setting-up-booking.md)), or word the guest field in the site's texts. |
| Beds24 has no room 2 for an apartment | Beds24 has room 2 for the apartment again | The site offers none of the apartment's weeks: correct `roomId` in the apartment's file, or the room in Beds24. |
| The booking page multiplier of an apartment in Beds24 is unreadable | … is read again | Its page shows no prices: write it in Beds24 as `*` and a number, such as `*0.9`, or leave it empty. |
| Beds24 opens an apartment other than by the week, arriving on the days it names | Beds24 opens the apartment by the week again | Those weeks are not offered: set the period up by the week, as step 3 of [setting up booking](setting-up-booking.md) says, or leave it if shorter stays there are meant for other channels. |
| A booking is paid in Stripe, but the payment is not recorded in Beds24 | A booking's payment is recorded in Beds24 now | Wait: Beds24 may be unreachable or refuse it, as for a booking deleted meanwhile, and the timer tries again. Where the room is on no page, record the payment in Beds24 by hand. When it is recorded, check that the invoice holds the payment once: a try whose answer was lost may have recorded it too, and the second is removed. |
| A booking is paid in Stripe, and the timer has stopped trying to settle it | — | To keep the stay: make sure in Beds24 that the booking is confirmed, holds this payment once on its invoice, and has had its confirmation sent. To give it up: refund the guest in Stripe and cancel the booking in Beds24. |
| A booking is not paid, and Beds24 has not cancelled it | A booking is cancelled now, and its week free | Wait: the timer tries again. |
| A booking is not paid, and the timer has stopped trying to free it | — | Check in Beds24 that it is cancelled, and cancel it if not. |
| A booking is confirmed in Beds24, but its session in Stripe is not marked | A booking's session in Stripe is marked as recorded now; or: … has its mark after all, so its confirmation was not sent | Wait: the timer marks it and has Beds24 send the confirmation. Where the mail says the mark may have been saved, or it ends with "after all", send the confirmation from Beds24. |
| Beds24 refused a new booking, or its answer was lost | — | The log names the room and the arrival. If Beds24 has a new booking of that stay from the API, without a payment and over an hour old, cancel it; a younger one may be a guest who is paying. |
| A booking is held without a checkout | — | Cancel it in Beds24. |
| Bookings are being started for a quarter of the free weeks within an hour, and the booking step takes no more | The booking step takes bookings again | Look in Beds24 at the new API bookings: if they are not from guests, a script is holding the weeks, and the site needs a check that a visitor is a person. The weeks free themselves as their payments expire, within an hour. |
| A booking is confirmed, but Beds24 may not have sent its confirmation | — | The answer to it was refused or lost, so it may have gone out: make sure the guest has it, and send it from Beds24 if not. |

## The machine afterwards

- **The proxy** is `/srv/proxy/compose.yml` with the Let's Encrypt address in `/srv/proxy/.env`,
  owned by root. A change, such as a new Traefik version, is made in these files, followed by
  `docker compose up -d` in the directory. The certificates are in the volume `proxy_acme` and are
  renewed by the proxy.
- **Security headers:** the site's `compose.yml` has the proxy send HSTS, `nosniff`, the referrer
  and permissions policies and `X-Robots-Tag`. The Content Security Policy comes from the site
  itself, with a nonce per page ([ADR 24](adr/0024-the-content-security-policy.md)): a policy added
  in the proxy would replace it.
- **When the browser warns about the certificate,** the proxy serves its own stand-in because it got
  none. `docker compose logs` in `/srv/proxy` says why; the usual causes are a host name that does
  not point at the machine yet, a closed port 80 and an address Let's Encrypt refuses.
- **Updates:** Ubuntu's unattended upgrades cover the system and Docker, which is installed from
  Ubuntu's archive. A new kernel waits for a restart of the machine.
- **Watching it:** nothing on the machine reports an outage. An external uptime check on the site's
  address is the means meant for a site of this size; the alerts above cover what it cannot see.

## A second site on the same machine

A machine can carry more than one site, for example a site under test beside another one: each is a
stack of its own behind the one proxy, with its own host name, directory and repository.

1. **Point the second host name at the machine,** as in step 4.
2. **Give its repository a deploy key of its own** (step 1) and add the public key on the machine:
   `sudo tee -a /home/deploy/.ssh/authorized_keys < site-deploy.pub`.
3. **Give it a stack name no other site on the machine uses.** The template names its stack `site`
   (`STACK_NAME` in `deploy.yml`); the second one changes that line if the first one also came from
   the template. Create its directory, `sudo install -d -o deploy -g deploy /srv/<stack name>`; a
   machine from `setup-machine.sh` has `/srv/site` already.
4. **Set up and push** as in steps 6 and 7, with `DEPLOY_HOST` and `DEPLOY_KNOWN_HOSTS` as for the
   first site, and `SITE_PASSWORD` while it is under test.

Two sites on one machine were not tried under load. At rest one app took 31 MiB on the rehearsal's
larger machine (below), so a second one should fit the smallest machine; that is an estimate. Deploy
the two sites one after the other, not at the same moment: the machine's registry login and its
cleanup of old images are shared.

## The machine's size

**The smallest machine tried, and enough: 1 vCPU, 1 GB of memory, 20 GB of disk.** The image is
built on the runner, so the machine only runs the proxy and the app. By the figures below 10 GB of
disk would do; that was not tried, and neither was memory under load.

Measured at rest shortly after a deployment of release `0.1.0`, on the rehearsal's larger machine:

<!-- prettier-ignore -->
| What | Figure |
|---|---|
| Memory of the app's container | 31 MiB |
| Memory of the proxy's container | 19 MiB |
| Memory in use on the whole machine, system included | 0.7 GiB; swap unused |
| The app's image on disk | 241 MB |
| The proxy's image on disk | 230 MB |
| Disk in use on the whole machine | 4.4 GB |

Fixed by the set-up: the app's memory for JavaScript objects is capped at 192 MB (`NODE_OPTIONS` in
`compose.yml`), each container keeps at most 30 MB of logs, and the machine has 1 GB of swap. During
a deployment the machine holds the old and the new image at once.

## Rehearsal

Run by the maintainer on 2026-11-15 on two fresh Ubuntu 24.04 VMs at Hetzner, a CPX02 (x64, 1 vCPU,
1 GB, 20 GB) and a CAX11 (ARM, 2 vCPU, 4 GB, 40 GB), from a private repository with the template and
`VERSION` at `0.1.0`. Both ended with the site live behind a certificate from Let's Encrypt; the ARM
machine was set up from `infra/cloud-init.yml`, which `infra/setup-machine.sh` later replaced with
the same steps.

On 2026-11-18 the maintainer deployed a second site, from the same private repository with `VERSION`
raised to `0.2.0`, onto an x64 machine that already ran another site. The steps of "A second site on
the same machine" were followed with `SITE_PASSWORD` set. The first run went through: the new site
answered 401 with a `WWW-Authenticate` header without the password and kept its `X-Robots-Tag`, and
the other site kept answering.

On 2026-12-02 the maintainer set up two fresh Ubuntu 26.04 VMs at Hetzner with
`infra/setup-machine.sh`, each run a second time on the same machine with `sudo`: a CPX02 (x64, 1
vCPU, 1 GB, 20 GB) with the script as its user data, and a CX23 (x64, 2 vCPU, 4 GB, 40 GB) with the
script run over SSH. Every run ended without an error. On the CX23 the second run left apt alone and
found the proxy still running, and the swap file was active and in `/etc/fstab`.

By 2026-12-04 the maintainer had also moved private sites to a new release by changing `VERSION`, on
machines that ran the old one; restarted a machine or Docker, after which the site came back by
itself; and opened a site to search engines with `INDEXED`.

- **Tried:** the machine from nothing on both architectures; the proxy with its certificate and the
  redirect from HTTP; the template from a private repository with a private image; the site against
  a real Beds24 account; a failed check of the address, which turns the run red; a second site
  beside another one behind the same proxy; a site closed with a password; a new release in the
  template's `VERSION`, onto a machine that had not run the site before and onto one that ran the
  old release; the machine's script as user data and over SSH, each run a second time; a restart of
  the machine or of Docker; `INDEXED`.
- **Not tried:** the set-up stopping on an address that was not filled in, beyond the check itself
  run by hand; the simulator beside the app (`SIM_IMAGE`); going back by a revert; two sites
  deployed at the same moment; a run for a commit that is no longer the head of `main`; a deployment
  by hand from a workstation; a certificate's renewal; another provider.
- **Checked without a machine:** `infra/cloud-init.yml`, before the script replaced it, against
  cloud-init's schema, the Compose files with `docker compose config`, and the template's deploy
  step against stand-ins for `ssh` and `scripts/deploy.sh`. `infra/setup-machine.sh` is checked by
  ShellCheck in CI.
