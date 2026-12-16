# A tenant-kit tenant, not generated yet

This repository was created from `davcs86/homelab-tenant-template` and holds no tenant yet. Generate it first: follow
`.agents/skills/setup-tenant/SKILL.md`. Ask the owner for `name`, `repository` and `image.registry` in
`tenantkit.yaml`; never guess them.

`tenantkit new` refuses to write over the files this template ships. Before running it, delete them:

```sh
git rm -r --quiet AGENTS.md CLAUDE.md README.md .agents .claude .github/workflows/refresh.yml
```

The generated tree brings its own `AGENTS.md`, `CLAUDE.md` and kit-owned `.agents/skills/`, at the kit version in
`tenantkit.yaml`.
