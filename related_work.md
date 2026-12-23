# Related Work and Research Progress

Status: public course-preview version
Date: 2026-12-23
Scope: public papers, public patents, and the development of the BeyondMuon research Agent

> This file is a public literature-progress overview. It is not a patent opinion, a proof of novelty, or a complete disclosure of any unpublished implementation.

## 1. Starting paper

The project starts from the public paper [Delving into Muon and Beyond: Deep Analysis and Extensions](https://arxiv.org/abs/2602.04669), also available from the [PMLR proceedings page](https://proceedings.mlr.press/v306/qi26c.html).

The paper provides the public research context for the project. Its main topics include:

- the relationship between Muon-style matrix optimization and spectral transformations;
- coupled Newton--Schulz iterations for matrix roots and inverse roots;
- RMS-style normalization and related optimizer routes;
- comparisons between matrix-aware optimization and more conventional adaptive updates.

These are source-paper contributions. They are not claimed as new contributions of this course project.

## 2. Related method families

### 2.1 Muon and matrix spectral optimization

Muon-style optimizers use matrix structure and orthogonalization-related transformations in the update path. The starting paper and its public code are therefore the primary baseline for this project. The course work treats the baseline as an external reference and keeps its attribution and license.

### 2.2 Newton--Schulz and matrix inverse roots

Newton--Schulz iterations and related coupled iterations are established numerical tools. A new project should not describe the use of a matrix inverse root, a coupled iteration, or a residual correction alone as an original contribution. The research Agent therefore separates source-paper methods from candidate extensions and requires an original-source check before an innovation statement is accepted.

### 2.3 Shampoo and structured preconditioning

[Shampoo](https://proceedings.mlr.press/v80/gupta18a.html) is a public example of structure-aware preconditioning. It is relevant as background for matrix or tensor-aware optimization, but the existence of structured preconditioning does not prove that two implementations are technically identical.

### 2.4 Recent correction, warm-start, and budget-aware work

The incremental radar also checks public work on finite corrections, warm starts, fixed matrix-multiplication budgets, and spectral estimation. Examples reviewed in the current cycle include:

- [Gram-Polynomial Orthogonalization](https://arxiv.org/html/2602.02500v4), which discusses polynomial structure and fixed-budget tradeoffs;
- [OSD: Orthogonal Spectral Descent](https://arxiv.org/html/2605.08949v3), which discusses warm-started dual corrections and finite correction costs;
- [Muon Can Fail Silently on Small Blocks](https://arxiv.org/html/2612.08388v1), which provides a low-precision and small-block failure boundary;
- [Muon-LoGo](https://arxiv.org/html/2611.39929v1), which is relevant to statistics- and threshold-guided orthogonalization choices;
- [Cost-free Spectral Estimation](https://arxiv.org/html/2609.33047v1), which is relevant to extracting spectral information from iteration intermediates;
- [US20230195457A1](https://patents.google.com/patent/US20230195457A1/en), which is a public patent example involving preconditioning, residual iteration, and convergence control in a different application setting.

These sources are comparison material. A title or abstract match is not treated as proof that a complete technical scheme has been disclosed.

## 3. What the research Agent adds

The Agent is designed to make literature comparison auditable rather than to replace a researcher or a patent professional. Its public workflow is:

1. search configured public paper and patent sources;
2. preserve source identity, date, response status, and failure status;
3. let the researcher select material for original-text or claim reading;
4. separate the source paper, the proposed research action, supporting evidence, conflicts, and unknowns;
5. produce a next-step experiment or verification checklist;
6. export a Markdown record that can be reviewed later.

The desktop version is used for broader source reading and evidence assembly. The Android version is used for user-triggered search, source-status review, local comparison, and Markdown export. Neither endpoint silently turns a failed request into a negative result or claims that a search is globally complete.

## 4. Current course research direction

The course extension studies whether an update-conditioned, budget-limited correction can be evaluated more carefully inside an AdamS-style matrix update. The public description is intentionally high level:

- identify a numerical-quality signal related to the current update;
- compare an original path with a limited correction path;
- refresh dependent state after a correction instead of mixing old and new state;
- compare alternative state handoffs and preserve a fallback path for invalid cases;
- record both positive effects and counterexamples.

The project does not claim that these words alone constitute a new patentable method. Exact formulas, thresholds, matrix-multiplication order, complete fallback conditions, and the full candidate implementation remain outside this public preview while the intellectual-property decision is pending.

## 5. Evidence and counterevidence recorded so far

The latest local evidence review used frozen replay data with 15 training seeds, 1,200 directions, and 382 directions that entered the correction branch. The most useful observation is a sequence effect: using a corrected root together with stale dependent state was worse than recomputing the dependent state after the correction.

The same review also preserved a counterexample: the two-sided state handoff was not the strongest option in the tested trigger subset; a one-sided `Q`-initial-state comparison performed better in that experiment. This prevents the report from presenting two-sided correction as a necessary or universally superior feature.

These observations are evidence for further research, not a patentability result. They still need independent data, larger models, real GPU measurements, low-precision tests, small-block tests, and a formal patent-database review.

## 6. Research Agent development progress

The public development sequence is summarized as follows:

- topic search and source-status handling;
- paper and original-text reading;
- patent-result retry and claim reading;
- innovation-versus-counterevidence comparison;
- batch reading and mechanism comparison;
- claim audit matrix and evidence graph;
- incremental radar snapshots that distinguish first local capture, revision, title-only change, and source failure;
- dual-platform manuals and mobile evidence review.

Git records are retained in the development repository. This preview branch contains only the public course documents and does not expose the full unpublished candidate history.

## 7. Open questions

The next research checks are:

1. Does the observed state-refresh effect hold on data that was not used to choose the candidate?
2. Does it remain when the matrix size and model size increase?
3. What happens on a real GPU with FP32, BF16, and FP16?
4. Do small blocks produce silent failures, and does the fallback path handle them?
5. Does the public prior-art search reveal a single source that already discloses the complete proposed sequence?

## 8. Boundary statement

This public overview supports a course demonstration of research-agent functionality and literature-analysis practice. It does not establish global novelty, inventive step, freedom to operate, or patent authorization. Before any complete algorithm or technical disclosure is made public, the researcher should confirm authorship, institutional intellectual-property rules, and filing strategy with the supervisor or the relevant intellectual-property office.
