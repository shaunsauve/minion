# Publishing the Minion page

`website/pages/` is a freeloadr pub, served at `https://snowcreeksoftware.com/minion/`. This file sits
outside `pages/` on purpose: `freeloadr push` uploads every non-hidden file under `pages/`.

- Workspace config: `.freeloadr/config.json` (gitignored; one binding `minion`, path `/minion`, root `website`).
- Publish: `freeloadr push` from the repo root. Only this workspace's pub is touched. The first time, bind the
  clean URL once with `freeloadr alias minion minion`.
- The CLI finds `deploy.conf` beside its own binary or up from the current directory (the freeloadr clone has it).
- Screenshots are synthetic (generic accounts and projects, a fake skills tree). Never use real data.
- The page links to the GitHub repo, its releases and each release's DMGs (operator, 2026-12-13). They 404 for visitors while `shaunsauve/minion` is private: make it public before `freeloadr push`. Each new release replaces the one Download line (only the latest is listed, with All releases linking to GitHub; operator 2026-12-15) and moves the hero buttons to its DMGs.
- The homepage tile and the more-apps entry live in the snowcreeksoftware workspace, not here.
