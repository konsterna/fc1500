# Deploying the public demo

The demo at fc1500.konsterna.dev is the web shell built exactly as a local build builds it - the Haskell bridge compiled by GHC's JavaScript backend (shell/build.sh), then the TypeScript shell bundled by Vite (pnpm build in web/) - served as a fully static site by Cloudflare Pages. Nothing runs on a server; the Pages project holds files, and this document holds the deployment's design and its one-time setup.

## Why GitHub Actions builds it

Cloudflare Pages can build a site itself when it is connected to a Git repository, but its build image has no GHC JavaScript cross compiler, and the bridge is half the site: without it the page is a device that never turns on. So the repository does not use Pages' Git integration. The **Deploy demo** workflow (.github/workflows/deploy-demo.yml) runs on every push to main: it installs the cross compiler with ghcup (javascript-unknown-ghcjs-9.12.2, cabal 3.16.1.0 - the versions the local build uses), builds the bridge, installs the JavaScript dependencies from the lockfile, builds the site, and deploys web/dist to the Pages project with wrangler, every tool pinned as the repository pins its tools (actions by commit SHA, wrangler by exact version). The project's Pages configuration is wrangler.toml at the repository root: the project name, fc1500, and the output directory.

## One-time setup (the repository owner's)

The workflow is gated on the repository variable DEMO_DEPLOY so that nothing fails before this setup exists. In order:

1. **The Pages project.** In the Cloudflare dashboard, create a Pages project named `fc1500` as an uploaded-assets (direct upload) project - the workflow's wrangler deploys create its deployments; no Git connection is made.
2. **The custom domain.** In the project's custom domains, add `fc1500.konsterna.dev`. The konsterna.dev zone is in the same account, so Cloudflare creates the DNS record itself.
3. **The API token.** Create a token dedicated to this deployment (a name like `fc1500-pages-deploy`), with the single permission Account - Cloudflare Pages - Edit, its account resources set to this one account, no zone permissions, and an expiry - a year is a reasonable span; renewal is issuing a new token and replacing the secret. Do not add a client-IP allowlist: the hosted runners' addresses vary, and an allowlist would break the deploy. Cloudflare offers no narrower scope for Pages - the permission is account-wide by design, reaching every Pages project in the account - so what bounds this token in practice is that it is dedicated, expiring, revocable on its own, and held only in this repository's secrets. Wrangler needs nothing else.
4. **The GitHub side.** In the repository's settings, add the secrets CLOUDFLARE_API_TOKEN (the token) and CLOUDFLARE_ACCOUNT_ID (the account's ID, shown in the dashboard), and the variable DEMO_DEPLOY with the value `true`.

From then on, every merge to main deploys, and the workflow can also be run by hand (workflow_dispatch). A deployment is verified by the workflow run going green and the page answering at the canonical URL; the browser scenario (spike/verify-device.mts) runs against the same built directory locally, so what deploys is what was verified.

## What this is not

This is the preparation of the demo's home, not its launch: no announcement, no README link, and no change to the site itself. The launch - the README's presentation of the demo, screenshots and the rest - is issue #34, in milestone 1.0.0, building on this preparation.
