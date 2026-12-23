# BeyondMuon: Research Agent and Course Extension

Course report public-preview version
Date: 2026-12-23
Source project: [Delving into Muon and Beyond: Deep Analysis and Extensions](https://arxiv.org/abs/2602.04669)

> This is a public course report. It describes the research workflow, publicly reviewable sources, and the current evidence boundary. It intentionally omits unpublished formulas, exact thresholds, complete candidate implementation details, and private research records.

## 1. Project summary

BeyondMuon is a research Agent for literature search, original-text review, patent-claim comparison, innovation screening, counterevidence tracking, and reproducible Markdown reporting. It is designed to help a researcher answer four different questions separately:

1. What public material can be found?
2. Which parts of a candidate idea are actually supported by readable source text?
3. What conflicts or simpler alternatives weaken the idea?
4. What experiment or source check should be done next?

The Agent is not a patent decision maker. It does not turn a search failure into evidence of absence, and it does not present a candidate innovation as globally new or guaranteed to be patentable.

## 2. Source paper and original contributions

The starting point is the public paper [Delving into Muon and Beyond: Deep Analysis and Extensions](https://arxiv.org/abs/2602.04669). The paper provides the baseline discussion of Muon-style matrix optimization, spectral transformations, coupled Newton--Schulz iterations, and related optimizer routes.

The following are treated as source-paper contributions rather than claims of this course project:

- the original Muon and matrix-optimization analysis;
- the public spectral transformation and coupled-iteration methods;
- the public comparisons and experimental findings in the source paper;
- the upstream implementation and its license.

The course work keeps source contributions separate from its own engineering and experimental extensions.

## 3. Why a research Agent is needed

Searching by title or abstract is not enough for innovation screening. A robust workflow must preserve source identity, publication date, readable locations, wording context, conflicts, and failed requests. It must also prevent several common mistakes:

- treating a similar title as a complete technical disclosure;
- combining fragments from several documents into a single nonexistent disclosure;
- treating a source timeout or HTTP 503 as a negative result;
- treating a local first capture as a paper's first publication;
- presenting a promising experiment as proof of inventive step;
- losing the exact source and experiment context after a conversation ends.

BeyondMuon addresses these problems with a source-status model, original-text and claim reading, mechanism comparison, claim audit, evidence graph, incremental radar snapshots, and Markdown export.

## 4. Main functions

### 4.1 Public literature and patent search

The user can search papers, patents, or both through configured public-source adapters. Results preserve source identifiers, dates when available, response status, and retryable failures. The search is user-triggered and does not run as a hidden background subscription.

### 4.2 Original-text and claim review

Selected papers and patent records can be opened for source reading. The Agent separates title or abstract evidence from readable paragraph, equation, figure, appendix, or claim evidence. It records when a source could not be opened instead of silently downgrading the source to a zero result.

### 4.3 Innovation and counterevidence review

A proposed innovation is decomposed into technical actions. Each action is reviewed against public sources, source context, supporting evidence, conflicts, and a next-step experiment. The output is an auditable research draft, not an automatic patent conclusion.

### 4.4 Evidence graph and incremental radar

The evidence graph links a claim to a source, a readable location, the surrounding context, and a proposed experiment. The incremental radar compares dated snapshots and distinguishes first local capture, version revision, title-only change, wording signal, and source failure.

### 4.5 Dual-platform use

The desktop endpoint is intended for wider original-text reading and evidence assembly. The Android endpoint supports user-triggered search, source-status review, local comparison, and Markdown export. They do not silently share credentials or historical tasks, and they do not claim to perform background real-time monitoring.

## 5. Related work

The public literature review is maintained in [related_work.md](related_work.md). The main comparison families are:

- Muon and matrix spectral optimization;
- Newton--Schulz and matrix inverse-root computation;
- Shampoo and structure-aware preconditioning;
- finite corrections, warm starts, and budget-aware numerical methods;
- low-precision and small-block failure analysis;
- public patent examples involving preconditioning, residual iteration, and convergence control.

Relevant public sources include [Shampoo](https://proceedings.mlr.press/v80/gupta18a.html), [Gram-Polynomial Orthogonalization](https://arxiv.org/html/2602.02500v4), [OSD](https://arxiv.org/html/2605.08949v3), [Muon-LoGo](https://arxiv.org/html/2611.39929v1), and [Cost-free Spectral Estimation](https://arxiv.org/html/2609.33047v1). These sources are used for comparison and boundary checking; they are not combined into a single disclosure merely because their keywords overlap.

## 6. Course extension and current evidence

The course extension asks whether an update-conditioned, budget-limited correction can be evaluated inside an AdamS-style matrix update. The public version records the research logic at a high level:

- evaluate a numerical-quality signal associated with the current update;
- compare the original path with a limited correction path;
- recompute dependent state after a correction so old and new states are not mixed;
- compare alternative initial-state handoffs;
- keep invalid-value handling and fallback behavior explicit;
- preserve counterexamples instead of reporting only the best result.

The latest frozen replay review used 15 training seeds, 1,200 directions, and 382 correction-trigger directions. It found a reproducible sequence effect: correcting a root while keeping stale dependent state performed worse than recomputing dependent state after the correction. It also found a counterexample to a broader claim: the tested two-sided handoff was weaker than the one-sided `Q`-initial-state comparison in the trigger subset.

The appropriate conclusion is therefore narrow: state refresh after correction is worth further validation, while two-sided handoff should not be presented as necessary or universally better. These results do not establish global novelty, inventive step, or patent authorization.

## 7. Development record

The project was developed through staged changes that include:

1. research-web and topic-search foundations;
2. original-text reading and source-failure handling;
3. patent search retry and claim reading;
4. innovation-versus-counterevidence review;
5. batch reading, mechanism comparison, and claim audit;
6. evidence graph and incremental radar snapshots;
7. dual-platform manuals and mobile evidence review;
8. V10.7 evidence strengthening and publication-boundary review.

The repository's Git history records the development process. This public-preview branch is intentionally limited to public course documents and does not publish the complete unpublished candidate algorithm history.

## 8. Reproducibility and public boundary

The public project can document its functions, source links, user workflow, test strategy, and high-level evidence summary. It does not include, in this preview:

- complete unpublished candidate formulas and thresholds;
- the complete trigger, correction, state-handoff, and fallback implementation;
- raw browser tasks, cookies, credentials, private paths, or personal identifiers;
- unfiltered internal patent notes or a complete unsubmitted claim draft.

Before publishing a complete implementation, the researcher should check the university's intellectual-property rules, authorship, inventor attribution, prior public disclosure, and filing strategy. A public search result is not a legal opinion.

## 9. Conclusion

BeyondMuon demonstrates a research-agent workflow that connects public search, source reading, innovation decomposition, counterevidence, experiment planning, and reproducible reporting. The current course evidence supports continuing to investigate correction-state refresh and alternative state handoffs. It also records negative results and source limitations, so the project does not overstate a candidate innovation as a proven invention.

For the course submission, the related-work overview is [related_work.md](related_work.md), and this file is the public report for the L-column link.
