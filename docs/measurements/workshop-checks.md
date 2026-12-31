# Workshop closure checks on a field hub (2026-10-19)

The two checks left open by the foundations chantier (`docs/MVP-STATUS.md` section 8): a "no" stops the closing
batch until the steward decides, and `handle` closes a note. Run by the orchestrator on the **unzipped field zip**
(`kanopai-v0.9-8-g42fea58-darwin-arm64`, ports 3001/7688/7475, the launcher's own generic principals), on a toy
application, so that the pilot hub stays untouched. Everything below went through `kanopai.sh` commands and the MCP.

## Setup

| Step | Command | Result |
|---|---|---|
| Anchors | `kanopai app add toyapp` | `application:toyapp` and `repository:toyapp` applied (submitted by steward, approved by steward-2) |
| Process graph | `kanopai producer process validate` then `submit` on the toy settlement of `producers/process/test/sample.ts`, without its links to graphs that do not exist (48 items of 55) | `process/toyapp` v1 applied; the 46 `document` evidence demoted to `inference` (their document is not on the hub), so every task and gateway is at `hypothesis`: 4 `tasks_are_sourced` violations reported, as expected |
| Session | `kanopai producer workshop open toyapp "Séance d'essai" --expert "Expert test" --audience business --date 2026-10-19`, three validation questions (`check-order`, gateway `order-valid`, `book-settlement`), answers `no` (with a correction), `unknown`, `yes` | q1 marked `[contradiction]`, q2 `[expert_to_find]` with note n1 opened, q3 `[answered]` |

## The "no" stops the batch

| Step | Result |
|---|---|
| `close --dry-run` | both submissions valid (workshop/toyapp 22 items, process/toyapp 1 item), nothing sent |
| `close` | `workshop/toyapp` sent, status `pending_review (introduces_contradiction)`; the batch stops before `process/toyapp`; exit 3 |
| `close` again before any decision | "still waits for review", exit 3, nothing sent |
| `review_submission` approve as `steward` (diff_hash from `get_submission`) | `approved` |
| `close` after the approval | `process/toyapp` evidence submission applied (graph v2), session closed, exit 0 |

**Defect found and fixed.** Right after the approval the hub was still applying the submission (`applying`); the
closure read that status, treated it as "neither applied nor waiting", and sent the 22 items again under a second
submission id (idempotent, so the graph was right, but two submissions carried the same session). Fix in
`packages/workshop-session/src/close.ts`: a submission that is not settled is waited for (`waitForSubmission`, the
same poll as a fresh send) before the closure decides; unit test added (`close.test.ts`). The README of the producer
says it.

## Notes and `handle`

| Step | Result |
|---|---|
| `kanopai producer workshop notes toyapp` | 1 open note: `note:toyapp-2026-10-19-1/n1 [expert_to_find]` on the gateway, question q2 |
| `handle toyapp note:toyapp-2026-10-19-1/n1 "<text>"` | applied (person key, auto-approved), exit 0 |
| `notes toyapp` again | 0 open notes |

## The queue after the session

`list_pending_decisions` for `application:toyapp`: the contradiction on `check-order` is a `question_to_ask`
(arbitration), q2 stays a `question_to_ask` ("expert to find": the note is handled, the question is not answered),
the tasks and gateways still at `hypothesis` are the other questions. The frontend sorts them the same way.

## Also observed

- `validate_delta` warns `atypical_endpoint` twice on the session: `concerns question->gateway` and `concerns
  note->gateway`. The workshop ontology lists the typical shapes; a gateway is a legitimate target (tasks and gateways
  are expert questions since 2026-10-16). To add to `catalog/workshop/1.0.0.yaml` typical shapes in a next minor version.
- The launcher runs `producer workshop` with the operator key, so the sessions live under `data/work/workshop` of
  the zip and the human evidence is signed by `operator`.
