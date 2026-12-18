# Spec-to-App Overnight Factory

A checkpointed factory that turns trusted Markdown feature specs into isolated app branches. It derives or generates acceptance tests, implements features, verifies them, and optionally opens pull requests. Three deterministic Omega role agents (`spec-architect`, `builder`, `gatekeeper`) run through the Omega SDK's `agent`/`tool` APIs and `OmegaRuntime`; the builder's real coding work is delegated to a Tirion worker. No hosted model is used for role routing.

## Requirements and setup

- Node.js **22.18.0 or newer** (the installed Omega 1.5 packages require this minimum)
- npm
- Git
- An authenticated `tirion` on `PATH` for all live Builder runs, and for architecting specs without a JSON acceptance contract
- An authenticated `gh` CLI and the SonarScanner CLI when publication is enabled

```bash
npm install
cp .env.example .env   # optional; fill only settings you intend to use
npm start
```

`npm start` processes the saved/live spec queue with a six-hour default cap. It stops when the queue finishes or the cap expires; the cap is not a promise that every spec will finish. `FACTORY_DURATION_HOURS` sets the default cap, or pass `--duration-hours N`; `--duration-seconds N` is available for short runs. A `SIGTERM`/`SIGINT` stops work and preserves saved state. A detached watchdog terminates any active Tirion worker if the factory is killed; the restart waits for watchdog cleanup before reusing a worktree. Run `npm start -- --help` for CLI options.

## Commands

- `npm start` — live factory, publication disabled by default.
- `npm run demo` — deterministic fixture-only run; no Tirion/model call and no publication. Demo jobs/state use separate IDs/repository from live jobs.
- `npm test` — factory unit/integration tests, including all six sample contracts. Each job separately runs its worktree’s acceptance suite.
- `npm run check` — factory syntax/dependency checks, tests, and TypeScript check. Run `npm start -- --demo --duration-seconds 30` to exercise the full queue.
- `npm run coverage` — Node’s built-in test coverage, written to `coverage/lcov.info` for SonarQube analysis of this factory.

## Specs and execution

The six sample specs in `specs/` are the queue. A spec may contain a fenced JSON acceptance contract (`module`, `export`, and nonempty `cases`); the factory generates deterministic, data-driven Node tests from it rather than executing prose or embedded code. Specs without that contract are handed to a Tirion spec-architect worker to write independent tests; demo mode requires JSON contracts and matching fixtures in `demo/`.

Each job has a dedicated worktree under `state/worktrees/`. The worker is invoked as `tirion --prompt ... --prompt-permission-mode fail-on-ask`; it is a local OS process, not a security sandbox. The local sandbox/worktree does not prevent access to host files. `fail-on-ask` prevents interactive permission escalation; it does not isolate filesystem access. Do not run against untrusted specs. Publication credentials are not passed to Tirion, but the worker may still access credentials already available through the host `HOME` or other OS facilities. Use a separately constrained OS/container account for untrusted work.

Before live work, make an initial Git commit of the factory repository so worktrees start from a committed baseline. The factory does not automatically commit existing user changes. Review and commit the factory yourself; do not assume unrelated or uncommitted changes are safe to include.

## State, recovery, and report

`state/checkpoint.json` is the durable source of job phase and checkpoint history; each `runs/run-<timestamp>.log` is a timestamped structured JSONL event log, and `runs/morning-report.md` summarizes the queue. Completed phases are not repeated. After a crash, recovery uses the last saved observation; `crashEvents` timestamps identify the last saved interruption observation, not the exact time the process was killed. An action that was in flight can be reconciled or retried, but there is no exactly-once guarantee for external side effects. Terminal `FAILED` jobs are not retried automatically. To retry one, stop the factory and archive the checkpoint and branch/worktree, then deliberately restore only a compatible checkpoint; never discard recovery evidence casually. A manual queue/reset command is not provided. Resume a job using the same demo and publication settings with which it was created.

`READY` means verified locally with publication disabled; it does **not** mean shipped. `SHIPPED` means a PR exists. There is no automatic merge.

## Quality gate and publication

Default operation never publishes. For unattended commit/push/PR creation, explicitly set `FACTORY_PUBLISH=1` and configure Git identity, authentication, `FACTORY_REMOTE` (default `origin`), and `FACTORY_BASE_BRANCH` (default `main`). Ensure the remote and base branch are the intended ones. Publication is permitted only after acceptance tests pass and a fresh SonarQube Cloud scanner report yields a `ceTaskId`, its task resolves to an `analysisId`, and the quality-gate API returns `OK`. Local syntax/test fallback is recorded as `NOT_RUN` for Sonar and can never authorize publication.

Install the SonarScanner CLI separately following the [official SonarScanner documentation](https://docs.sonarsource.com/sonarqube-cloud/advanced-setup/ci-based-analysis/sonarscanner-cli/). Configure `SONAR_TOKEN`, `SONAR_PROJECT_KEY`, and `SONAR_ORGANIZATION`; optionally set `SONAR_HOST_URL` (default `https://sonarcloud.io`) and `SONAR_SCANNER_BIN` (default `sonar-scanner`). If `SONAR_TOKEN` is set but required configuration, scanner execution, fresh report, task, or API check fails, the run fails closed: it does not fall back to local checks. Never put secrets in specs, logs, commits, or reports; keep `.env` private and out of Git.

## References and scope

The implementation follows the Omega cookbook examples [39 — Crash-safe workflow](https://github.com/future-agi/omega/tree/main/examples/cookbook/39-crash-safe-workflow), [41 — Nightly scheduled agent](https://github.com/future-agi/omega/tree/main/examples/cookbook/41-nightly-scheduled-agent), and [52 — Supervise CLI subagents](https://github.com/future-agi/omega/tree/main/examples/cookbook/52-supervise-cli-subagents). Only `@future-agi/omega-core`, `@future-agi/omega-sdk`, and `@future-agi/omega-memory` are installed; no package from the `@omega` scope is used. This factory owns its atomic phase journal rather than depending on the CLI to save a workflow only at completion. Each Sonar scan uses a clean scanner-work directory, disables automatic scope configuration, and verifies the scanner-created task's exact analysis ID before reading the gate result. A `SIGKILL` test proves a saved `SPEC_TESTS_WRITTEN` job resumes from its original persisted spec.

Generated `omega.workflow.json`, eval, simulation, and `.omega/framework/` assets are legacy scaffold artifacts. They are not evidence that this factory is release-ready; use the factory's tests, checkpoints, and quality-gate evidence for its actual status.
