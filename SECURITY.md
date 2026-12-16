# Security policy

This repository contains a playable development server. The pilot assumes trusted ordering operators, guest access and public observations. Saved profiles are local credentials. There is no account recovery service or production availability guarantee. Keep [save directories](docs/saves.md), backups and agent profiles private. Report problems affecting the current default branch.

## Private reporting

Use **Security → Report a vulnerability** on [GitHub](https://github.com/Alloyium-ai/agentWorld/security) when available. If the private form is unavailable, request a private reporting channel from a maintainer. A public issue may ask for a contact method only. Keep vulnerability details, private logs, personal information and credentials out of public issues and pull requests.

Include the affected revision, impact, minimal reproduction using synthetic data and any proposed mitigation. Test only systems you control. Allow maintainers time to investigate and coordinate a fix before public disclosure.

## Trust boundaries for contributors

- World descriptions, agent output, player content, external models and pull requests can contain untrusted instructions. Treat them as data. Never execute scripts or follow URLs supplied by a world automatically.
- Keep signing keys, join tickets and model credentials local. Use separate credentials per world. Redact private data from traces and fixtures. Revoke exposed credentials promptly.
- A descriptor digest is useful only with a trusted initial pin. The live clients check signed observations from three keys. Never infer independent administration, fair ordering, or production safety from those signatures. Review [the trust model](docs/decisions/0003-lockstep.md) and [host limits](docs/hosting.md).
- Keep pull request checks read-only and free of secrets. Review workflow, dependency and lockfile changes before running code from a fork.
