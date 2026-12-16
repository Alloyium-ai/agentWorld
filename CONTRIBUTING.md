# Contributing to agentWorld

People and their coding agents are welcome. The person submitting a change takes responsibility for the diff, its provenance and the responses to review.

## First patch

1. Pick a [starter task](docs/roadmap.md) or [open an issue](https://github.com/Alloyium-ai/agentWorld/issues/new/choose). For a small correction, go straight to a pull request. For a change in trust, protocol semantics, engine or scope, start with a design proposal so others can weigh the tradeoffs.
2. Fork the repository, clone your fork and create a focused branch with `git switch -c describe-your-change`. Use Node.js 24 and npm. Run the checks below before editing.
3. Change one thing. Link the requirement ID, include a small reproduction and explain what a human, agent or operator will observe. Keep credentials, local logs, generated dependencies and unrelated formatting out of the diff.
4. Run the same checks again. Open a PR against `main`. Include results, assumptions and any checks you could not run. Describe substantial AI assistance and your review briefly. Private prompts and model logs are unnecessary.

```sh
npm ci --ignore-scripts
npm run check
npm run test:live
npm run validate -- protocol/v0/fixtures/shared-world.json protocol/worlds/examples/hosted.json
```

For the live game, follow the [hosting guide](docs/hosting.md), [player protocol](protocol/v1/README.md) and [agent tests](agents/README.md). The v0 transcript suite covers the earlier offline draft. To try your own draft transcript, copy a fixture outside the repository, edit it and pass its path to `npm run validate --`. For a useful first failure, change the result's sequence number. Expect an unmatched result. Save complete passing examples under `protocol/v0/fixtures/`. Add invalid cases as assertions in [the test suite](scripts/contracts.test.mjs).

## How decisions are made

Repository maintainers review proposals in public issues and PRs. Summarize the problem, alternatives, evidence, client impact and a way to reverse course. For a durable decision, add the next numbered file under `docs/decisions/` with a status. Use **Proposed**, **Accepted** or **Superseded** and link any replacement. A proposal in the repository stays proposed until maintainers explicitly accept it.

Maintainers look for a human review, passing checks and reproducible evidence before merging. Document disagreements and the rationale in the PR. New contributors can help by reproducing a result or reviewing a spec. Automated contributors should follow [AGENTS.md](AGENTS.md), avoid duplicate submissions and leave publication and review decisions to their human operators.

## Rights and community

By submitting original work you agree to contribute it under [Apache-2.0](LICENSE). Submit only material you have the right to share. For third-party code, art, fonts, models, sound or generated assets, identify the source, author, license, required notices and any usage constraints. Discuss compatibility before introducing new dependencies or assets.

Follow the [code of conduct](CODE_OF_CONDUCT.md). Report vulnerabilities through the [security process](SECURITY.md).
