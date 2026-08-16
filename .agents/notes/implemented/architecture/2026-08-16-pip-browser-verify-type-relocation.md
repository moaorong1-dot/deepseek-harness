# Agent Note: Picture-in-picture browser — verify-type relocation, root-scope projection bridge, and the typert dotted-key cycle

Status: implemented

English | [中文](2026-08-16-pip-browser-verify-type-relocation.zh.md)

> Scope: the three cross-package decisions that made the picture-in-picture browser feature compile under the harness's composite-project-reference discipline: where the `browser_verify` payload types live, how a root-scoped `shell.overlay` entry reads a session-bound projection, and how a typert dotted-key Remote alias is called. Plus a recorded clean-build tension the feature surfaced.

## Problem

The pip-browser domain (`@deepseek-ai/dsh-pip-browser`) and the tool consumer (`@deepseek-ai/dsh-tool-browser`) both need the `browser_verify` execution result and its request shape. The domain owns the `pip/verify` session event and the `pip.verify` Remote; the consumer owns the `browser_verify` model tool and the single execution implementation (`executeBrowserVerify`). A naive split puts the request/result types in the domain package and the execution in the consumer, but then the consumer needs a **type-only** project reference to the domain while the domain needs a **runtime** reference to the consumer — a cycle the TypeScript composite project graph rejects (`TS6202`). Separately, the picture-in-picture panel registers into `shell.overlay`, a root-scoped list slot whose standard kit carries no session-bound `useProjection` — so the panel has no framework channel for the current session's `pip` projection. Finally, the typert generator emits the `@Remote('annotations.add')` alias as a dotted string key, which is not a valid JavaScript identifier.

## Decision

### Verify payload types live on the browser Service Definition package

`BrowserVerifyRequest` and `PipVerifyResult` are declared in `packages/browser/browser/src/verify.ts`, and the `pip/verify` `SessionEventMap` augmentation is declared there too. Both the consumer (`dsh-tool-browser`) and the domain (`dsh-pip-browser`) already reference the Service Definition package, so the type edge is one-directional in both cases and the composite graph stays acyclic. The domain's `types.ts` re-exports the two types for its client namespace; the `pip/panel`, `pip/annotation`, and `pip/annotation-clear` events stay on the domain (they are pip-only). Semantic fit: a verify result is a browser-seam product consumed by two roles, so the seam owns it.

Typert enforces that a Remote-boundary type be exported from a **public non-root type subpath**; the verify types therefore ship under `@deepseek-ai/dsh-browser/verify` (a dedicated export), and every consumer imports them from that subpath, not the root.

### A switching observable bridges root scope to the current session's pip face

`createCurrentPipProjectionSource(sessions)` (in `ui-pip/src/client/projection-source.ts`) returns one `HostObservable<PipProjection | undefined>` that subscribes to `sessions.list` (current-session moves) and, for whichever session is current, to that session's `projections.faceOf('pip')`. The source is returned from the entry's inject `hooks` compartment, so the renderer binds it to `usePipProjection` and the panel reads the projection like any framework hook. This is apply-world subscription composition (the slot rules bar subscription machinery only inside business components); both observable identities stay stable (one source per inject closure; `getSnapshot` returns the same reference until the underlying face moves).

### Typert dotted-key aliases are called with bracket access

`@Remote('annotations.add')` emits the wire key `'annotations.add'`; the generated client namespace types it as a string-keyed member, so callers use `ctx.remote.pip['annotations.add'](sessionId, request)`. A dot-free alias (like `verify`) is a normal property access.

## Consequences

- The consumer and the domain share one execution path (`executeBrowserVerify`) with no duplicated verify logic (R7-H2): the `browser_verify` tool and the `pip.verify` Remote both forward to it; only that function writes the `pip/verify` event.
- The panel stays a pure-props component: the current-session projection arrives through a framework-bound hook, not a hand-made subscription.
- Cross-package type references for Remote boundaries must use a non-root subpath; a future Remote method whose payload type lives only on the root export will fail the typert analyzer at build time.

## Alternatives considered

| Rejected | One-line reason |
|---|---|
| Verify types on the domain, consumer references the domain (type-only) | Composite project-reference cycle (`TS6202`); paths-to-source bypass hits `rootDir`/`TS6307` |
| Verify types on the consumer, domain references the consumer (type-only) | Same cycle in the other direction |
| Inject callbacks that synchronously read the projection snapshot | Violates "everything a render reads that can change arrives through a framework hook" |
| A session-scoped slot for the panel | No frame-wide floating surface exists; `shell.overlay` is the additive root-scope seat for exactly this |

## Recorded clean-build tension (not introduced, surfaced)

`npx tsc -b tsconfig.client.json --clean` reports a `sessions: SessionStore` vs `sessions: ISessions` `Context` merge conflict once the `api/remotes` client assembly statically imports the pip Remote contribution. The trigger is `api/remotes/src/client/agent-lookup.ts`'s pre-existing `import type { Session } from '@deepseek-ai/dsh-session'` (main entry, which carries the host-side `Context.sessions: SessionStore` declaration); the pip import causes the assembly to recompile fully under `--clean`, surfacing the host/client sessions-type split that incremental builds hide. Incremental `tsc -b tsconfig.client.json` and the host aggregate (`tsconfig.host.json`) are green. The structural fix is to thread `Session` through a non-root subpath or a local type in `agent-lookup.ts`; that is a repository-level change outside this feature's scope and is left for a separate sweep.
