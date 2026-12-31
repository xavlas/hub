// The implementation exposes exactly the interface of docs/MODULES.json: every exported function and type is
// mutually assignable with its verbatim declaration (checked by tsc in `pnpm lint`), and nothing else is exported.
import { describe, expect, it } from "vitest";
import * as Impl from "../../src/store/index.ts";
import type * as Decl from "./interface.decl.ts";

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
function same<A, B>(_proof: Same<A, B>): void {}

describe("store interface", () => {
  it("matches the declared signatures", () => {
    same<typeof Impl.connect, typeof Decl.connect>(true);
    same<typeof Impl.ensureSchema, typeof Decl.ensureSchema>(true);
    same<typeof Impl.ensureReaderUser, typeof Decl.ensureReaderUser>(true);
    same<typeof Impl.ensureHub, typeof Decl.ensureHub>(true);
    same<typeof Impl.hubSeq, typeof Decl.hubSeq>(true);
    same<typeof Impl.readKernel, typeof Decl.readKernel>(true);
    same<typeof Impl.readLayer, typeof Decl.readLayer>(true);
    same<typeof Impl.writeTx, typeof Decl.writeTx>(true);
    same<typeof Impl.runRead, typeof Decl.runRead>(true);
    same<typeof Impl.explainLayer, typeof Decl.explainLayer>(true);
    same<typeof Impl.runLayerBounded, typeof Decl.runLayerBounded>(true);
    same<Impl.PlanOperator, Decl.PlanOperator>(true);
    same<Impl.BoundedRows, Decl.BoundedRows>(true);
    same<typeof Impl.toPlain, typeof Decl.toPlain>(true);
    same<typeof Impl.lookupElements, typeof Decl.lookupElements>(true);
    same<typeof Impl.lookupNodeBriefs, typeof Decl.lookupNodeBriefs>(true);
    same<typeof Impl.streamScopeIds, typeof Decl.streamScopeIds>(true);
    same<typeof Impl.countForeignLinks, typeof Decl.countForeignLinks>(true);
    same<typeof Impl.streamForeignLinks, typeof Decl.streamForeignLinks>(true);
    same<typeof Impl.findEvidenceTargeting, typeof Decl.findEvidenceTargeting>(true);
    same<typeof Impl.loadEvidenceFacts, typeof Decl.loadEvidenceFacts>(true);
    same<typeof Impl.findProbableDuplicates, typeof Decl.findProbableDuplicates>(true);
    same<typeof Impl.fragileFacts, typeof Decl.fragileFacts>(true);
    same<typeof Impl.contradictsFacts, typeof Decl.contradictsFacts>(true);
    same<typeof Impl.graphsScopedOn, typeof Decl.graphsScopedOn>(true);
    same<typeof Impl.graphsWithScope, typeof Decl.graphsWithScope>(true);
    same<typeof Impl.getGraph, typeof Decl.getGraph>(true);
    same<typeof Impl.getGraphs, typeof Decl.getGraphs>(true);
    same<typeof Impl.applyBatch, typeof Decl.applyBatch>(true);
    same<typeof Impl.startApply, typeof Decl.startApply>(true);
    same<typeof Impl.writeEvidence, typeof Decl.writeEvidence>(true);
    same<typeof Impl.writeNodes, typeof Decl.writeNodes>(true);
    same<typeof Impl.writeLinks, typeof Decl.writeLinks>(true);
    same<typeof Impl.retireNodes, typeof Decl.retireNodes>(true);
    same<typeof Impl.retireLinks, typeof Decl.retireLinks>(true);
    same<typeof Impl.setNodeProps, typeof Decl.setNodeProps>(true);
    same<typeof Impl.setLinkProps, typeof Decl.setLinkProps>(true);
    same<typeof Impl.updateEvidence, typeof Decl.updateEvidence>(true);
    same<typeof Impl.writeEvents, typeof Decl.writeEvents>(true);
    same<typeof Impl.recountGraph, typeof Decl.recountGraph>(true);
    same<typeof Impl.finishApply, typeof Decl.finishApply>(true);
    same<typeof Impl.saveSubmission, typeof Decl.saveSubmission>(true);
    same<typeof Impl.patchSubmission, typeof Decl.patchSubmission>(true);
    same<typeof Impl.getSubmission, typeof Decl.getSubmission>(true);
    same<typeof Impl.listSubmissionRecords, typeof Decl.listSubmissionRecords>(true);
    same<typeof Impl.submissionsByStatus, typeof Decl.submissionsByStatus>(true);
    same<typeof Impl.lastReplaceSubmission, typeof Decl.lastReplaceSubmission>(true);
    same<typeof Impl.toSubmissionSummary, typeof Decl.toSubmissionSummary>(true);

    same<Impl.StoreConfig, Decl.StoreConfig>(true);
    same<Impl.Store, Decl.Store>(true);
    same<Impl.SchemaReport, Decl.SchemaReport>(true);
    same<Impl.NodeRow, Decl.NodeRow>(true);
    same<Impl.LinkRow, Decl.LinkRow>(true);
    same<Impl.EvidenceRow, Decl.EvidenceRow>(true);
    same<Impl.EventRow, Decl.EventRow>(true);
    same<Impl.SetRow, Decl.SetRow>(true);
    same<Impl.EvidenceUpdateRow, Decl.EvidenceUpdateRow>(true);
    same<Impl.GraphRecord, Decl.GraphRecord>(true);
    same<Impl.SubmissionRecord, Decl.SubmissionRecord>(true);
    same<Impl.StoredElement, Decl.StoredElement>(true);
    same<Impl.NodeBrief, Decl.NodeBrief>(true);
    same<Impl.ForeignLink, Decl.ForeignLink>(true);
    same<Impl.ApplyProgress, Decl.ApplyProgress>(true);
  });

  it("exports exactly the declared functions", () => {
    expect(Object.keys(Impl).sort()).toEqual(
      [
        "applyBatch",
        "connect",
        "explainLayer",
        "contradictsFacts",
        "countForeignLinks",
        "ensureHub",
        "ensureReaderUser",
        "ensureSchema",
        "findEvidenceTargeting",
        "findProbableDuplicates",
        "finishApply",
        "fragileFacts",
        "getGraph",
        "getGraphs",
        "getSubmission",
        "graphsScopedOn",
        "graphsWithScope",
        "hubSeq",
        "lastReplaceSubmission",
        "listSubmissionRecords",
        "loadEvidenceFacts",
        "lookupElements",
        "lookupNodeBriefs",
        "patchSubmission",
        "readKernel",
        "readLayer",
        "recountGraph",
        "retireLinks",
        "retireNodes",
        "runLayerBounded",
        "runRead",
        "saveSubmission",
        "setLinkProps",
        "setNodeProps",
        "startApply",
        "streamForeignLinks",
        "streamScopeIds",
        "submissionsByStatus",
        "toPlain",
        "toSubmissionSummary",
        "updateEvidence",
        "writeEvents",
        "writeEvidence",
        "writeLinks",
        "writeNodes",
        "writeTx",
      ].sort(),
    );
  });
});
