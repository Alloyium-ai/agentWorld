# Work before gameplay

The milestones below are exit tests. No calendar dates or runtime features are promised. Start with a small example or experiment and publish the result so another contributor can repeat it.

## 0 · Review the foundation (current)

Review the [release gates](requirements.md), [rendering choice](decisions/0001-rendering.md), [trust model](decisions/0002-world-trust.md) and [hosted wire examples](../protocol/v0/README.md). Agree on the smallest useful verified session before committing to gameplay.

| First contribution | Done when |
| --- | --- |
| **A · Explain an unfamiliar message** | Identify an ambiguity from an independent client's perspective, link the relevant field and add a minimal example or clarification |
| **B · Permission changes** | Add a complete JSON fixture where permission changes after an observation. Show a forbidden result, unchanged state and a successful next sequence. The fixture suite discovers the file automatically |
| **C · Test a second language** | Parse both player fixtures in another language, compare public snapshots and document one interoperability issue or a reproducible pass. No network or model key required |
| **D · Review the trust boundary** | Trace a substituted directory entry or a stale gateway response. Identify who detects it, what evidence is required and a test that should fail |
| **E · Accessibility review** | Sketch keyboard navigation and status text for joining, latency, confirmation and rejection. Map each state to its protocol evidence and flag gaps |

Use the [contribution guide](../CONTRIBUTING.md) before submitting. Keep the examples synthetic and free of credentials.

## 1 · Prove the boundaries in parallel

- **Replay** · Define the genesis, canonical encoding and ordered log. Publish known-answer state hashes and an independent replay check for SIM-1.
- **Hosted sandbox** · Serve the probe over loopback, publish a headless example and run two separate client processes. Test denied joins, stale decisions, duplicate requests and disconnects. Exercise NET-1 with directories blocked.
- **Consensus experiment** · Compare existing replicated-state-machine implementations using the same replay inputs. Publish the fault and latency results for BFT-1 through BFT-3. Specify how agents and browsers verify finality, freshness and action authorization. No custom consensus implementation.
- **Renderer experiment** · Display the recorded public snapshots with a minimal Three.js scene, accessible controls and no special authority. Record frame times and startup costs. Do not couple this test to the consensus library.

## 2 · Integrate a verified session

Connect a browser and two headless agents, including a second-language client, to the same independently operated pilot. Verify agreement under loss, restart and operator failure. Publish deployment, moderation, incident response and recovery instructions. Record all measured results against the release gates.

## 3 · Choose the first interaction

Use the latency, visibility and accessibility findings to propose one game interaction. Specify the agent observation, allowed action, result, human controls and failure cases together. Run the full [release matrix](requirements.md) on that interaction before calling the game playable.
