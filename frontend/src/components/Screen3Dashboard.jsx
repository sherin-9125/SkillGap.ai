import { useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  Award,
  BarChart3,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Compass,
  ExternalLink,
  GitCompare,
  Lock,
  MessageSquarePlus,
  RotateCcw,
  Sliders,
  Sparkles,
  Target,
  ThumbsDown,
  ThumbsUp,
  Unlock,
  X,
} from "lucide-react";
import {
  fetchRoleFeedback,
  submitRoleFeedback,
  toggleRoadmapSkill,
} from "../api";

const COCKPIT_TABS = [
  { id: "simulator", label: "Overview & Simulator", icon: Sliders },
  { id: "explorer", label: "Skill Explorer", icon: BarChart3 },
  { id: "roadmap", label: "Actionable Roadmap", icon: Compass },
  { id: "compare", label: "Role Comparison", icon: GitCompare },
];

export default function Screen3Dashboard({ initialData, onReset }) {
  const [dashboard, setDashboard] = useState(initialData);
  const [activeRoleTab, setActiveRoleTab] = useState("role_1");
  const [activeView, setActiveView] = useState("simulator");

  // Interactive Simulator State
  const [simulatedUris, setSimulatedUris] = useState([]);

  // Skill Explorer & Slide-Over Inspector Drawer State
  const [matrixFilter, setMatrixFilter] = useState("all");
  const [inspectedSkillUri, setInspectedSkillUri] = useState(null);

  // Roadmap & Study Pace Slider State
  const [togglingUri, setTogglingUri] = useState(null);
  const [expandedNode, setExpandedNode] = useState(null);
  const [weeklyHours, setWeeklyHours] = useState(10);

  // Peer Calibration State
  const [feedbackStats, setFeedbackStats] = useState({
    total_votes: 0,
    helpful_pct: null,
    peer_tips: [],
  });
  const [vote, setVote] = useState(null);
  const [peerTip, setPeerTip] = useState("");
  const [feedbackSent, setFeedbackSent] = useState(false);

  const hasRole2 = Boolean(dashboard.role_comparison);
  const activeReadiness =
    activeRoleTab === "role_2" && hasRole2
      ? dashboard.role_comparison.role_2
      : dashboard.role_1_readiness;
  const activeRoadmap =
    activeRoleTab === "role_2" && hasRole2
      ? dashboard.role_2_roadmap
      : dashboard.role_1_roadmap;

  // Reset simulated selections when switching roles
  useEffect(() => {
    setSimulatedUris([]);
    setInspectedSkillUri(null);
  }, [activeRoleTab]);

  useEffect(() => {
    let ignore = false;
    async function loadFeedback() {
      try {
        const res = await fetchRoleFeedback(activeReadiness.occupation_uri);
        if (!ignore) {
          setFeedbackStats(res);
          setVote(null);
          setPeerTip("");
          setFeedbackSent(false);
        }
      } catch {
        // ignore feedback fetch errors
      }
    }
    loadFeedback();
    return () => {
      ignore = true;
    };
  }, [activeReadiness.occupation_uri]);

  async function handleToggleSkill(skillUri) {
    if (togglingUri) return;
    setTogglingUri(skillUri);
    try {
      const updated = await toggleRoadmapSkill(dashboard.session_id, skillUri);
      setDashboard(updated);
      setSimulatedUris((prev) => prev.filter((u) => u !== skillUri));
    } catch (err) {
      alert(err.message || "Failed to update skill status.");
    } finally {
      setTogglingUri(null);
    }
  }

  async function handleFeedbackSubmit(e) {
    e.preventDefault();
    if (vote === null) return;
    try {
      await submitRoleFeedback({
        occupationUri: activeReadiness.occupation_uri,
        isHelpful: vote,
        peerTip,
      });
      setFeedbackSent(true);
      const refreshed = await fetchRoleFeedback(activeReadiness.occupation_uri);
      setFeedbackStats(refreshed);
    } catch (err) {
      alert(err.message || "Could not save feedback.");
    }
  }

  // Derived Metrics & Simulator Calculations
  const coreSkills = useMemo(
    () => activeReadiness.skill_matrix.filter((s) => s.bucket === "core"),
    [activeReadiness.skill_matrix]
  );

  const bonusSkills = useMemo(
    () => activeReadiness.skill_matrix.filter((s) => s.bucket !== "core"),
    [activeReadiness.skill_matrix]
  );

  const simulatableCandidates = useMemo(() => {
    return activeReadiness.skill_matrix
      .filter((s) => s.status !== "matched")
      .sort((a, b) => {
        if (a.bucket === "core" && b.bucket !== "core") return -1;
        if (a.bucket !== "core" && b.bucket === "core") return 1;
        return (a.estimated_hours || 8) - (b.estimated_hours || 8);
      });
  }, [activeReadiness.skill_matrix]);

  const simulationStats = useMemo(() => {
    const totalCore = Math.max(coreSkills.length, 1);
    const baseCorePct = activeReadiness.core_readiness_pct;

    const simulatedCoreAdds = coreSkills.filter((s) =>
      simulatedUris.includes(s.skill_uri)
    );
    const addedPoints = simulatedCoreAdds.reduce(
      (acc, s) => acc + (s.status === "partial" ? 0.5 : 1.0),
      0
    );

const projectedCorePct = Math.min(
      100,
      Math.round(baseCorePct + (addedPoints / totalCore) * 100)
    );
    const gainPct = Math.max(0, Math.round(projectedCorePct - baseCorePct));

    const simulatedHours = activeReadiness.skill_matrix
      .filter((s) => simulatedUris.includes(s.skill_uri))
      .reduce((acc, s) => acc + (s.estimated_hours || 6), 0);

    // Count locked roadmap nodes that would unlock if simulated skills are acquired
    const unlockedBySim = activeRoadmap.nodes.filter(
      (n) =>
        !n.is_unlocked &&
        n.blocked_by?.length > 0 &&
        n.blocked_by.every((b) => simulatedUris.includes(b.skill_uri))
    ).length;

    return {
      projectedCorePct,
      gainPct,
      simulatedHours,
      unlockedBySim,
    };
  }, [
    coreSkills,
    activeReadiness.core_readiness_pct,
    activeReadiness.skill_matrix,
    simulatedUris,
    activeRoadmap.nodes,
  ]);

  function toggleSimulateSkill(uri) {
    setSimulatedUris((prev) =>
      prev.includes(uri) ? prev.filter((u) => u !== uri) : [...prev, uri]
    );
  }

  // Next Recommended Action (First unlocked incomplete roadmap node)
  const nextRecommendedNode = useMemo(
    () =>
      activeRoadmap.nodes.find(
        (n) => n.status !== "matched" && n.is_unlocked
      ) || activeRoadmap.nodes.find((n) => n.status !== "matched"),
    [activeRoadmap.nodes]
  );

  // Target Ready Date Calculation based on weeklyHours slider
  const targetReadyDate = useMemo(() => {
    const weeks = Math.max(
      1,
      Math.ceil(activeReadiness.core_remaining_hours / weeklyHours)
    );
    const date = new Date();
    date.setDate(date.getDate() + weeks * 7);
    return {
      weeks,
      formatted: date.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      }),
    };
  }, [activeReadiness.core_remaining_hours, weeklyHours]);

  // Inspected Skill Object for Slide-Over Drawer
  const inspectedSkill = useMemo(() => {
    if (!inspectedSkillUri) return null;
    const matrixItem = activeReadiness.skill_matrix.find(
      (s) => s.skill_uri === inspectedSkillUri
    );
    const roadmapNode = activeRoadmap.nodes.find(
      (n) => n.skill_uri === inspectedSkillUri
    );
    return matrixItem ? { ...matrixItem, roadmapNode } : null;
  }, [inspectedSkillUri, activeReadiness.skill_matrix, activeRoadmap.nodes]);

  const filteredMatrix = activeReadiness.skill_matrix.filter((item) =>
    matrixFilter === "all" ? true : item.status === matrixFilter
  );

  return (
    <div className="mx-auto max-w-6xl space-y-6 pb-12">
      {/* PERSISTENT TOP COCKPIT HEADER */}
      <div className="rounded-2xl border border-hairline bg-choc-card p-6 transition-all">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-widest text-copper-light">
                <Sparkles className="h-3.5 w-3.5" />
                Career Intelligence / 03
              </span>
              <span className="text-hairline-strong">•</span>
              <span className="font-mono text-[11px] text-ink-muted">
                Entry-Level Core Calibration
              </span>
            </div>

            <h1 className="mt-2 font-serif text-2xl sm:text-3xl font-semibold tracking-tight text-ink capitalize">
              {activeReadiness.occupation_label}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {hasRole2 && (
              <div className="inline-flex rounded-xl border border-hairline-strong bg-choc-canvas p-1 text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => setActiveRoleTab("role_1")}
                  className={`rounded-lg px-3 py-1.5 capitalize transition-all cursor-pointer ${
                    activeRoleTab === "role_1"
                      ? "bg-copper text-graphite shadow-sm"
                      : "text-ink-muted hover:text-ink"
                  }`}
                >
                  {dashboard.role_1_readiness.occupation_label}
                </button>
                <button
                  type="button"
                  onClick={() => setActiveRoleTab("role_2")}
                  className={`rounded-lg px-3 py-1.5 capitalize transition-all cursor-pointer ${
                    activeRoleTab === "role_2"
                      ? "bg-copper text-graphite shadow-sm"
                      : "text-ink-muted hover:text-ink"
                  }`}
                >
                  {dashboard.role_comparison.role_2.occupation_label}
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={onReset}
              className="inline-flex items-center gap-1.5 rounded-xl border border-hairline-strong bg-choc-surface px-3.5 py-2 text-xs font-semibold text-ink-muted hover:border-copper hover:text-ink transition-colors cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              New / Updated Resume
            </button>
          </div>
        </div>

        {/* Live Readiness Progress Bar + Next Action Pill */}
        <div className="mt-6 grid gap-4 border-t border-hairline pt-5 lg:grid-cols-12 lg:items-center">
          <div className="lg:col-span-7 space-y-2">
            <div className="flex items-baseline justify-between">
              <span className="font-mono text-xs uppercase tracking-wider text-ink-muted">
                Overall Role Readiness
              </span>
              <div className="flex items-baseline gap-2 font-mono">
                <span className="text-2xl font-bold text-ink">
                  {activeReadiness.core_readiness_pct}%
                </span>
                {simulationStats.gainPct > 0 && (
                  <span className="rounded-md border border-copper/40 bg-copper/15 px-2 py-0.5 text-xs font-semibold text-copper-light">
                    → {simulationStats.projectedCorePct}% Simulated (+
                    {simulationStats.gainPct}%)
                  </span>
                )}
              </div>
            </div>

            {/* Dual-Layer Smooth Progress Bar */}
            <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-choc-canvas border border-hairline">
              {/* Simulated Projected Layer */}
              {simulationStats.gainPct > 0 && (
                <div
                  className="absolute inset-y-0 left-0 rounded-full bg-gap-hatch transition-all duration-500"
                  style={{ width: `${simulationStats.projectedCorePct}%` }}
                />
              )}
              {/* Actual Readiness Layer */}
              <div
                className="relative h-full rounded-full bg-copper transition-all duration-500"
                style={{ width: `${activeReadiness.core_readiness_pct}%` }}
              />
            </div>

            <div className="flex flex-wrap items-center gap-4 text-xs text-ink-muted font-mono">
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-petrol-light" />
                <strong className="text-petrol-light">
                  {activeReadiness.counts.matched}
                </strong>{" "}
                Matched
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-copper-light" />
                <strong className="text-copper-light">
                  {activeReadiness.counts.partial}
                </strong>{" "}
                Partial
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-burgundy-light" />
                <strong className="text-burgundy-light">
                  {activeReadiness.counts.missing}
                </strong>{" "}
                Gaps
              </span>
            </div>
          </div>

          {/* Recommended Next Action */}
          <div className="lg:col-span-5">
            {nextRecommendedNode ? (
              <div className="flex items-center justify-between gap-3 rounded-xl border border-hairline-strong bg-choc-surface px-4 py-3">
                <div className="min-w-0">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-copper-light">
                    Recommended Next Action
                  </span>
                  <p className="truncate text-sm font-semibold text-ink mt-0.5">
                    {nextRecommendedNode.preferred_label}
                  </p>
                  <p className="font-mono text-[11px] text-ink-muted">
                    Est. {nextRecommendedNode.remaining_hours}h • Unlocks roadmap step #
                    {nextRecommendedNode.step}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setActiveView("roadmap");
                    setExpandedNode(nextRecommendedNode.skill_uri);
                  }}
                  className="shrink-0 inline-flex items-center gap-1 rounded-lg bg-copper px-3.5 py-2 text-xs font-bold text-graphite hover:bg-copper-light transition-colors cursor-pointer"
                >
                  Start <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : (
              <div className="rounded-xl border border-petrol/40 bg-petrol/10 px-4 py-3 text-xs text-ink">
                <span className="font-semibold text-petrol-light">
                  Target Core Complete:
                </span>{" "}
                All essential skills for this role are matched.
              </div>
            )}
          </div>
        </div>
      </div>

      {/* COCKPIT VIEW SWITCHER */}
      <div className="flex overflow-x-auto rounded-2xl border border-hairline bg-choc-card p-1.5 gap-1.5">
        {COCKPIT_TABS.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeView === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveView(tab.id)}
              className={`flex flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-xl px-4 py-2.5 text-xs font-semibold transition-all cursor-pointer ${
                isActive
                  ? "bg-copper text-graphite shadow-sm"
                  : "text-ink-muted hover:bg-choc-surface hover:text-ink"
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{tab.label}</span>
              {tab.id === "simulator" && simulatedUris.length > 0 && (
                <span
                  className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                    isActive
                      ? "bg-graphite/20 text-graphite"
                      : "bg-copper text-graphite"
                  }`}
                >
                  {simulatedUris.length}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* ===================================================================== */}
      {/* VIEW 1: OVERVIEW & INTERACTIVE READINESS SIMULATOR                    */}
      {/* ===================================================================== */}
      {activeView === "simulator" && (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Left: Interactive Bar Breakdown */}
          <div className="lg:col-span-5 space-y-6">
            <div className="rounded-2xl border border-hairline bg-choc-card p-6 space-y-5">
              <div className="flex items-center justify-between">
                <h2 className="font-serif text-lg font-semibold text-ink">
                  Readiness Architecture
                </h2>
                <Award className="h-4.5 w-4.5 text-copper-light" />
              </div>

              {/* Bar 1: Core Essentials */}
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs">
                  <span className="font-medium text-ink">
                    Core Essential Skills ({coreSkills.length})
                  </span>
                  <span className="font-mono font-semibold text-copper-light">
                    {simulationStats.projectedCorePct}%
                  </span>
                </div>
                <div className="relative h-3 w-full overflow-hidden rounded-full bg-choc-canvas border border-hairline">
                  <div
                    className="absolute inset-y-0 left-0 bg-gap-hatch transition-all duration-500"
                    style={{ width: `${simulationStats.projectedCorePct}%` }}
                  />
                  <div
                    className="relative h-full bg-copper transition-all duration-500"
                    style={{ width: `${activeReadiness.core_readiness_pct}%` }}
                  />
                </div>
                <p className="text-[11px] text-ink-muted">
                  Mandatory baseline competencies required to pass screening.
                </p>
              </div>

              {/* Bar 2: Competitive Edge */}
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs">
                  <span className="font-medium text-ink">
                    Competitive Edge ({bonusSkills.length})
                  </span>
                  <span className="font-mono font-semibold text-petrol-light">
                    {activeReadiness.competitive_edge_pct}%
                  </span>
                </div>
                <div className="h-3 w-full overflow-hidden rounded-full bg-choc-canvas border border-hairline">
                  <div
                    className="h-full bg-petrol-light transition-all duration-500"
                    style={{
                      width: `${activeReadiness.competitive_edge_pct}%`,
                    }}
                  />
                </div>
                <p className="text-[11px] text-ink-muted">
                  Differentiating skills that elevate you above entry-level peers.
                </p>
              </div>

              {/* Bar 3: Critical vs Beneficial Gap Ratio */}
              <div className="border-t border-hairline pt-4 space-y-2">
                <span className="font-mono text-[11px] uppercase tracking-wider text-ink-muted">
                  Gap Priority Distribution
                </span>
                <div className="flex h-3 w-full overflow-hidden rounded-full bg-choc-canvas border border-hairline">
                  {(() => {
                    const missingCore = coreSkills.filter(
                      (s) => s.status !== "matched"
                    ).length;
                    const missingBonus = bonusSkills.filter(
                      (s) => s.status !== "matched"
                    ).length;
                    const totalGaps = Math.max(missingCore + missingBonus, 1);
                    const corePct = Math.round((missingCore / totalGaps) * 100);
                    return (
                      <>
                        <div
                          className="h-full bg-burgundy-light"
                          style={{ width: `${corePct}%` }}
                          title={`Critical Core Gaps: ${missingCore}`}
                        />
                        <div
                          className="h-full bg-brass"
                          style={{ width: `${100 - corePct}%` }}
                          title={`Beneficial Bonus Gaps: ${missingBonus}`}
                        />
                      </>
                    );
                  })()}
                </div>
                <div className="flex justify-between font-mono text-[11px] text-ink-muted">
                  <span className="flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-burgundy-light" />
                    Critical Core Gaps (
                    {coreSkills.filter((s) => s.status !== "matched").length})
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-brass" />
                    Beneficial Edge (
                    {bonusSkills.filter((s) => s.status !== "matched").length})
                  </span>
                </div>
              </div>
            </div>

            {/* Simulator Impact Summary Card */}
            <div className="rounded-2xl border border-copper/40 bg-choc-surface p-6 space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs uppercase tracking-wider text-copper-light">
                  Simulated Career Trajectory
                </span>
                {simulatedUris.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSimulatedUris([])}
                    className="font-mono text-[11px] text-ink-muted hover:text-copper-light underline cursor-pointer"
                  >
                    Reset
                  </button>
                )}
              </div>

              <div className="grid grid-cols-3 gap-3 pt-1">
                <div className="rounded-xl border border-hairline bg-choc-card p-3">
                  <p className="font-mono text-[10px] text-ink-muted uppercase">
                    Projected
                  </p>
                  <p className="mt-1 font-mono text-xl font-bold text-copper-light">
                    {simulationStats.projectedCorePct}%
                  </p>
                </div>
                <div className="rounded-xl border border-hairline bg-choc-card p-3">
                  <p className="font-mono text-[10px] text-ink-muted uppercase">
                    Effort
                  </p>
                  <p className="mt-1 font-mono text-xl font-bold text-ink">
                    +{simulationStats.simulatedHours}h
                  </p>
                </div>
                <div className="rounded-xl border border-hairline bg-choc-card p-3">
                  <p className="font-mono text-[10px] text-ink-muted uppercase">
                    Unlocks
                  </p>
                  <p className="mt-1 font-mono text-xl font-bold text-petrol-light">
                    +{simulationStats.unlockedBySim}
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Right: What-If Skill Selector */}
          <div className="lg:col-span-7 rounded-2xl border border-hairline bg-choc-card p-6">
            <div className="border-b border-hairline pb-4 mb-4">
              <h2 className="font-serif text-lg font-semibold text-ink">
                What-If Readiness Simulator
              </h2>
              <p className="text-xs text-ink-muted mt-1">
                Select missing or partial skills you plan to acquire next to see
                your projected readiness jump in real time.
              </p>
            </div>

            {simulatableCandidates.length === 0 ? (
              <p className="text-sm text-ink-muted py-8 text-center">
                You have already matched every skill in this role matrix!
              </p>
            ) : (
              <div className="grid gap-2.5 sm:grid-cols-2 max-h-[380px] overflow-y-auto pr-1">
                {simulatableCandidates.map((skill) => {
                  const isSelected = simulatedUris.includes(skill.skill_uri);
                  const impactPts = Math.max(
                    1,
                    Math.round(
                      ((skill.status === "partial" ? 0.5 : 1.0) /
                        Math.max(coreSkills.length, 1)) *
                        100
                    )
                  );
                  return (
                    <button
                      key={skill.skill_uri}
                      type="button"
                      onClick={() => toggleSimulateSkill(skill.skill_uri)}
                      className={`flex items-center justify-between rounded-xl border p-3.5 text-left transition-all cursor-pointer ${
                        isSelected
                          ? "border-copper bg-copper/10"
                          : "border-hairline bg-choc-surface hover:border-hairline-strong"
                      }`}
                    >
                      <div className="min-w-0 pr-2">
                        <p className="truncate text-xs font-semibold text-ink">
                          {skill.preferred_label}
                        </p>
                        <div className="mt-1 flex items-center gap-2 font-mono text-[10px] text-ink-muted">
                          <span
                            className={
                              skill.bucket === "core"
                                ? "text-burgundy-light font-semibold"
                                : "text-brass"
                            }
                          >
                            {skill.bucket === "core" ? "CRITICAL" : "BONUS"}
                          </span>
                          <span>•</span>
                          <span>{skill.estimated_hours}h</span>
                        </div>
                      </div>

                      <span
                        className={`shrink-0 rounded-lg px-2 py-1 font-mono text-[11px] font-bold ${
                          isSelected
                            ? "bg-copper text-graphite"
                            : "border border-hairline-strong bg-choc-card text-ink-muted"
                        }`}
                      >
                        {skill.bucket === "core" ? `+${impactPts}%` : "Edge"}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* VIEW 2: INTERACTIVE SKILL EXPLORER + SLIDE-OVER INSPECTOR DRAWER      */}
      {/* ===================================================================== */}
      {activeView === "explorer" && (
        <div className="rounded-2xl border border-hairline bg-choc-card p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline pb-4 mb-5">
            <div>
              <h2 className="font-serif text-xl font-semibold text-ink">
                Interactive Skill Intelligence ({filteredMatrix.length})
              </h2>
              <p className="text-xs text-ink-muted mt-0.5">
                Click any skill card to inspect role importance, dependencies, and
                resume proof tips.
              </p>
            </div>

            <div className="flex gap-1 rounded-xl border border-hairline bg-choc-surface p-1 text-xs font-semibold">
              {[
                { id: "all", label: "All" },
                { id: "matched", label: "Strong" },
                { id: "partial", label: "Partial" },
                { id: "missing", label: "Missing" },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setMatrixFilter(tab.id)}
                  className={`rounded-lg px-3 py-1.5 transition-colors cursor-pointer ${
                    matrixFilter === tab.id
                      ? "bg-copper text-graphite"
                      : "text-ink-muted hover:text-ink"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            {filteredMatrix.map((skill) => {
              const proficiencyPct =
                skill.status === "matched"
                  ? 100
                  : skill.status === "partial"
                  ? 50
                  : 0;
              return (
                <button
                  key={skill.skill_uri}
                  type="button"
                  onClick={() => setInspectedSkillUri(skill.skill_uri)}
                  className="group rounded-xl border border-hairline bg-choc-surface p-4 text-left hover:border-copper transition-all cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-ink group-hover:text-copper-light transition-colors">
                        {skill.preferred_label}
                      </p>
                      <div className="mt-1 flex items-center gap-2 font-mono text-[11px] text-ink-muted">
                        <span
                          className={
                            skill.bucket === "core"
                              ? "text-copper-light font-semibold"
                              : "text-brass"
                          }
                        >
                          {skill.bucket === "core"
                            ? "Critical Core"
                            : "Beneficial Edge"}
                        </span>
                        <span>•</span>
                        <span>{skill.estimated_hours}h est.</span>
                      </div>
                    </div>

                    <span
                      className={`shrink-0 rounded-md px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                        skill.status === "matched"
                          ? "bg-petrol/15 text-petrol-light border border-petrol-light/30"
                          : skill.status === "partial"
                          ? "bg-copper/15 text-copper-light border border-copper/40"
                          : "bg-burgundy/15 text-burgundy-light border border-burgundy/40"
                      }`}
                    >
                      {skill.status === "matched" ? "Strong" : skill.status}
                    </span>
                  </div>

                  {/* Proficiency Visual Bar */}
                  <div className="mt-3 flex items-center gap-3">
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-choc-canvas">
                      <div
                        className={`h-full rounded-full ${
                          skill.status === "matched"
                            ? "bg-petrol-light"
                            : skill.status === "partial"
                            ? "bg-copper"
                            : "w-0"
                        }`}
                        style={{ width: `${proficiencyPct}%` }}
                      />
                    </div>
                    <span className="font-mono text-[10px] text-ink-subtle">
                      {proficiencyPct}%
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* VIEW 3: ACTIONABLE ROADMAP + WEEKLY PACE SLIDER                       */}
      {/* ===================================================================== */}
      {activeView === "roadmap" && (
        <div className="space-y-6">
          {/* Study Pace Interactive Bar */}
          <div className="rounded-2xl border border-hairline bg-choc-card p-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <span className="font-mono text-[11px] uppercase tracking-wider text-copper-light">
                  Interactive Sprint Pacing
                </span>
                <h2 className="font-serif text-lg font-semibold text-ink mt-0.5">
                  {activeReadiness.core_remaining_hours} Hours Remaining • Ready
                  by {targetReadyDate.formatted}
                </h2>
              </div>

              <div className="flex items-center gap-4 min-w-[240px]">
                <div className="flex-1">
                  <div className="flex justify-between font-mono text-xs mb-1">
                    <span className="text-ink-muted">Study Pace</span>
                    <span className="font-bold text-copper-light">
                      {weeklyHours} hrs/wk
                    </span>
                  </div>
                  <input
                    type="range"
                    min={4}
                    max={25}
                    value={weeklyHours}
                    onChange={(e) => setWeeklyHours(Number(e.target.value))}
                    className="w-full accent-copper cursor-pointer"
                  />
                </div>
                <div className="rounded-xl border border-hairline-strong bg-choc-surface px-3 py-2 text-center font-mono">
                  <p className="text-sm font-bold text-ink">
                    {targetReadyDate.weeks}w
                  </p>
                  <p className="text-[10px] text-ink-muted">Sprint</p>
                </div>
              </div>
            </div>
          </div>

          {/* Sequenced Topological Roadmap */}
          <div className="rounded-2xl border border-hairline bg-choc-card p-6">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-4 mb-5">
              <div>
                <h3 className="font-serif text-xl font-semibold text-ink">
                  Prerequisite Learning Sequence ({activeRoadmap.total_nodes}{" "}
                  Milestones)
                </h3>
                <p className="text-xs text-ink-muted mt-1">
                  <span className="font-mono text-petrol-light font-semibold">
                    {activeRoadmap.unlocked_count}
                  </span>{" "}
                  Unlocked Now •{" "}
                  <span className="font-mono text-ink font-semibold">
                    {activeRoadmap.locked_count}
                  </span>{" "}
                  Locked by Prerequisites
                </p>
              </div>
            </div>

            <div className="space-y-3">
              {activeRoadmap.nodes.map((node) => {
                const isDone = node.status === "matched";
                const isExpanded = expandedNode === node.skill_uri;

                return (
                  <div
                    key={node.skill_uri}
                    className={`rounded-xl border transition-colors ${
                      isDone
                        ? "border-petrol/30 bg-choc-surface/60"
                        : node.is_unlocked
                        ? "border-hairline-strong bg-choc-surface"
                        : "border-dashed border-hairline-strong bg-choc-canvas/60"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3 p-4">
                      <div className="flex items-start gap-3 min-w-0 flex-1">
                        <input
                          type="checkbox"
                          checked={isDone}
                          disabled={togglingUri === node.skill_uri}
                          onChange={() => handleToggleSkill(node.skill_uri)}
                          className="mt-1 h-4 w-4 rounded border-hairline-strong accent-copper cursor-pointer"
                        />

                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-semibold text-copper-light">
                              #{String(node.step).padStart(2, "0")}
                            </span>
                            <span
                              className={`text-sm font-semibold ${
                                isDone
                                  ? "line-through text-ink-subtle"
                                  : "text-ink"
                              }`}
                            >
                              {node.preferred_label}
                            </span>

                            {node.in_live_jd && (
                              <span className="rounded-md bg-copper px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-graphite">
                                JD Priority
                              </span>
                            )}

                            {node.study_card.tier === 1 && (
                              <span className="rounded-md border border-brass/50 bg-brass/10 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-brass">
                                Curated Guide
                              </span>
                            )}
                          </div>

                          {!isDone &&
                            !node.is_unlocked &&
                            node.blocked_by.length > 0 && (
                              <p className="mt-1.5 flex items-center gap-1.5 text-xs text-ink-muted">
                                <Lock className="h-3 w-3 shrink-0 text-burgundy-light" />
                                <span>
                                  Requires:{" "}
                                  <strong className="font-medium text-ink">
                                    {node.blocked_by
                                      .map((b) => b.preferred_label)
                                      .join(", ")}
                                  </strong>
                                </span>
                              </p>
                            )}
                        </div>
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        {isDone ? (
                          <span className="inline-flex items-center gap-1 font-mono text-xs font-semibold text-petrol-light">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Completed
                          </span>
                        ) : node.is_unlocked ? (
                          <span className="inline-flex items-center gap-1 font-mono text-xs font-semibold text-copper-light">
                            <Unlock className="h-3.5 w-3.5" />
                            Ready ({node.remaining_hours}h)
                          </span>
                        ) : (
                          <span className="font-mono text-xs text-ink-subtle">
                            {node.remaining_hours}h
                          </span>
                        )}

                        <button
                          type="button"
                          onClick={() =>
                            setExpandedNode(isExpanded ? null : node.skill_uri)
                          }
                          className="inline-flex items-center gap-1.5 rounded-lg border border-hairline-strong bg-choc-card px-3 py-1.5 text-xs font-semibold text-ink hover:border-copper hover:text-copper-light transition-colors cursor-pointer"
                        >
                          <BookOpen className="h-3.5 w-3.5 text-copper-light" />
                          Study Card
                          {isExpanded ? (
                            <ChevronUp className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="border-t border-hairline bg-choc-card px-5 py-4 text-sm space-y-3.5 rounded-b-xl">
                        {node.study_card.description && (
                          <p className="text-xs leading-relaxed text-ink-muted">
                            {node.study_card.description}
                          </p>
                        )}

                        {node.study_card.checklist?.length > 0 && (
                          <div>
                            <p className="font-mono text-[11px] font-semibold uppercase tracking-wider text-copper-light mb-2">
                              Practical Exercises & Checklist
                            </p>
                            <ul className="list-disc pl-5 space-y-1.5 text-xs text-ink">
                              {node.study_card.checklist.map((stepText, idx) => (
                                <li key={idx}>{stepText}</li>
                              ))}
                            </ul>
                          </div>
                        )}

                        {node.study_card.mini_project && (
                          <div className="rounded-xl border border-copper/40 bg-choc-surface p-3.5 text-xs text-ink">
                            <span className="font-mono text-[11px] uppercase tracking-wider font-semibold text-copper-light">
                              Recommended Mini-Project:{" "}
                            </span>
                            {node.study_card.mini_project}
                          </div>
                        )}

                        {node.study_card.resources?.length > 0 && (
                          <div className="flex flex-wrap gap-2 pt-1">
                            {node.study_card.resources.map((res, idx) => (
                              <a
                                key={idx}
                                href={res.url}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1.5 rounded-lg border border-copper/50 bg-copper/10 px-3 py-1.5 text-xs font-semibold text-copper-light hover:bg-copper hover:text-graphite transition-colors"
                              >
                                {res.title}
                                <ExternalLink className="h-3 w-3" />
                              </a>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* VIEW 4: MULTI-ROLE COMPARISON & PEER CALIBRATION                      */}
      {/* ===================================================================== */}
      {activeView === "compare" && (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="lg:col-span-8 rounded-2xl border border-hairline bg-choc-card p-6 space-y-6">
            <div>
              <h2 className="font-serif text-xl font-semibold text-ink">
                Occupation Suitability Comparison
              </h2>
              <p className="text-xs text-ink-muted mt-1">
                Compare readiness scores and identify high-leverage overlapping
                skills across roles.
              </p>
            </div>

            {hasRole2 ? (
              <>
                {/* Visual Readiness Bars for Both Roles */}
                <div className="space-y-4 rounded-xl border border-hairline bg-choc-surface p-5">
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-xs font-semibold">
                      <span className="capitalize text-ink">
                        {dashboard.role_1_readiness.occupation_label}
                      </span>
                      <span className="font-mono text-copper-light">
                        {dashboard.role_1_readiness.core_readiness_pct}% Core
                        Readiness
                      </span>
                    </div>
                    <div className="h-3 w-full overflow-hidden rounded-full bg-choc-canvas">
                      <div
                        className="h-full rounded-full bg-copper"
                        style={{
                          width: `${dashboard.role_1_readiness.core_readiness_pct}%`,
                        }}
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex justify-between text-xs font-semibold">
                      <span className="capitalize text-ink">
                        {dashboard.role_comparison.role_2.occupation_label}
                      </span>
                      <span className="font-mono text-petrol-light">
                        {dashboard.role_comparison.role_2.core_readiness_pct}%
                        Core Readiness
                      </span>
                    </div>
                    <div className="h-3 w-full overflow-hidden rounded-full bg-choc-canvas">
                      <div
                        className="h-full rounded-full bg-petrol-light"
                        style={{
                          width: `${dashboard.role_comparison.role_2.core_readiness_pct}%`,
                        }}
                      />
                    </div>
                  </div>
                </div>

                {/* High-ROI Shared Gaps */}
                <div>
                  <h3 className="font-mono text-xs uppercase tracking-wider text-copper-light mb-3">
                    High-ROI Overlapping Gaps (
                    {dashboard.role_comparison.shared_gap_count} Shared Skills)
                  </h3>
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    {dashboard.role_comparison.shared_high_roi_skills.map(
                      (s) => (
                        <div
                          key={s.skill_uri}
                          className="flex items-center justify-between rounded-xl border border-hairline-strong bg-choc-surface px-3.5 py-2.5 text-xs"
                        >
                          <span className="font-semibold text-ink truncate pr-2">
                            {s.preferred_label}
                          </span>
                          <span className="font-mono text-[11px] text-copper-light shrink-0">
                            {s.estimated_hours}h
                          </span>
                        </div>
                      )
                    )}
                  </div>
                </div>
              </>
            ) : (
              <div className="rounded-xl border border-dashed border-hairline-strong bg-choc-surface p-8 text-center space-y-3">
                <Target className="h-7 w-7 text-copper-light mx-auto" />
                <p className="text-sm font-semibold text-ink">
                  Single Occupation Mode Active
                </p>
                <p className="text-xs text-ink-muted max-w-md mx-auto">
                  Start a new analysis and select a second target role (e.g., Data
                  Scientist vs. Machine Learning Engineer) to unlock side-by-side
                  readiness bars and shared skill overlap.
                </p>
                <button
                  type="button"
                  onClick={onReset}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-copper px-4 py-2 text-xs font-bold text-graphite hover:bg-copper-light cursor-pointer"
                >
                  Compare Two Roles
                </button>
              </div>
            )}
          </div>

          {/* Peer Calibration Widget */}
          <div className="lg:col-span-4 rounded-2xl border border-hairline bg-choc-card p-6 flex flex-col justify-between">
            <div>
              <div className="flex items-center gap-2">
                <MessageSquarePlus className="h-4 w-4 text-copper-light" />
                <h3 className="font-serif text-lg font-semibold text-ink">
                  Peer Calibration
                </h3>
              </div>
              <p className="mt-1.5 text-xs text-ink-muted leading-relaxed">
                {feedbackStats.helpful_pct !== null
                  ? `${feedbackStats.helpful_pct}% of peers found this role mapping accurate (${feedbackStats.total_votes} votes)`
                  : "Rate this occupation's skill mapping accuracy."}
              </p>

              {!feedbackSent ? (
                <form onSubmit={handleFeedbackSubmit} className="mt-4 space-y-3">
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setVote(true)}
                      className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border py-2 text-xs font-semibold transition-colors cursor-pointer ${
                        vote === true
                          ? "border-petrol-light bg-petrol text-ink"
                          : "border-hairline-strong bg-choc-surface text-ink-muted hover:text-ink"
                      }`}
                    >
                      <ThumbsUp className="h-3.5 w-3.5" /> Accurate
                    </button>
                    <button
                      type="button"
                      onClick={() => setVote(false)}
                      className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border py-2 text-xs font-semibold transition-colors cursor-pointer ${
                        vote === false
                          ? "border-burgundy-light bg-burgundy/20 text-burgundy-light"
                          : "border-hairline-strong bg-choc-surface text-ink-muted hover:text-ink"
                      }`}
                    >
                      <ThumbsDown className="h-3.5 w-3.5" /> Needs Work
                    </button>
                  </div>

                  <textarea
                    rows={2}
                    maxLength={280}
                    value={peerTip}
                    onChange={(e) => setPeerTip(e.target.value)}
                    placeholder="Optional peer tip (max 280 chars)..."
                    className="w-full rounded-xl border border-hairline bg-choc-surface p-2.5 text-xs text-ink placeholder:text-ink-subtle focus:border-copper focus:outline-none"
                  />

                  <button
                    type="submit"
                    disabled={vote === null}
                    className="w-full rounded-xl bg-copper py-2.5 text-xs font-bold text-graphite hover:bg-copper-light disabled:opacity-40 transition-colors cursor-pointer"
                  >
                    Submit Calibration
                  </button>
                </form>
              ) : (
                <div className="mt-4 rounded-xl border border-petrol-light/40 bg-petrol/15 p-3 text-xs font-medium text-petrol-light">
                  Calibration saved. Thank you!
                </div>
              )}
            </div>

            {feedbackStats.peer_tips?.length > 0 && (
              <div className="mt-5 border-t border-hairline pt-4">
                <p className="font-mono text-[11px] uppercase tracking-wider text-ink-muted mb-2">
                  Recent Student Notes
                </p>
                <div className="space-y-2 max-h-36 overflow-y-auto">
                  {feedbackStats.peer_tips.map((t) => (
                    <p
                      key={t.id}
                      className="rounded-lg border border-hairline bg-choc-surface p-2.5 text-xs text-ink"
                    >
                      “{t.peer_tip}”
                    </p>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* SLIDE-OVER SKILL INSPECTOR DRAWER                                     */}
      {/* ===================================================================== */}
      {inspectedSkill && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-xs">
          <div className="h-full w-full max-w-md overflow-y-auto border-l border-hairline-strong bg-choc-card p-6 space-y-6">
            <div className="flex items-start justify-between gap-3 border-b border-hairline pb-4">
              <div>
                <span className="font-mono text-[10px] uppercase tracking-widest text-copper-light">
                  Skill Intelligence Dossier
                </span>
                <h3 className="mt-1 font-serif text-2xl font-semibold text-ink">
                  {inspectedSkill.preferred_label}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setInspectedSkillUri(null)}
                className="rounded-lg border border-hairline-strong bg-choc-surface p-1.5 text-ink-muted hover:border-copper hover:text-ink cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Status & Priority Badges */}
            <div className="grid grid-cols-2 gap-3 font-mono text-xs">
              <div className="rounded-xl border border-hairline bg-choc-surface p-3">
                <p className="text-[10px] text-ink-muted uppercase">Status</p>
                <p
                  className={`mt-1 font-semibold ${
                    inspectedSkill.status === "matched"
                      ? "text-petrol-light"
                      : inspectedSkill.status === "partial"
                      ? "text-copper-light"
                      : "text-burgundy-light"
                  }`}
                >
                  {inspectedSkill.status === "matched"
                    ? "Strong Match (100%)"
                    : inspectedSkill.status === "partial"
                    ? "Partial Evidence (50%)"
                    : "Missing Competency (0%)"}
                </p>
              </div>
              <div className="rounded-xl border border-hairline bg-choc-surface p-3">
                <p className="text-[10px] text-ink-muted uppercase">Priority</p>
                <p className="mt-1 font-semibold text-ink">
                  {inspectedSkill.bucket === "core"
                    ? "Critical Core"
                    : "Competitive Edge"}
                </p>
              </div>
            </div>

            {/* Why It Matters for Target Role */}
            <div className="space-y-1.5">
              <h4 className="font-mono text-[11px] uppercase tracking-wider text-ink-muted">
                Role Relevance & Importance
              </h4>
              <p className="text-xs leading-relaxed text-ink">
                {inspectedSkill.roadmapNode?.study_card?.description ||
                  `Classified as a ${
                    inspectedSkill.bucket === "core"
                      ? "core entry-level requirement"
                      : "differentiating bonus competency"
                  } for ${
                    activeReadiness.occupation_label
                  } within the ESCO v1.2.1 occupational taxonomy.`}
              </p>
            </div>

            {/* Prerequisites & Dependencies */}
            {inspectedSkill.roadmapNode?.blocked_by?.length > 0 && (
              <div className="space-y-2">
                <h4 className="font-mono text-[11px] uppercase tracking-wider text-ink-muted">
                  Prerequisite Dependencies
                </h4>
                <div className="flex flex-wrap gap-1.5">
                  {inspectedSkill.roadmapNode.blocked_by.map((dep) => (
                    <span
                      key={dep.skill_uri}
                      className="rounded-lg border border-hairline-strong bg-choc-surface px-2.5 py-1 text-xs font-medium text-ink"
                    >
                      {dep.preferred_label}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* Resume Evidence & Improvement Recommendation */}
            <div className="rounded-xl border border-copper/40 bg-choc-surface p-4 space-y-2">
              <h4 className="font-mono text-[11px] uppercase tracking-wider text-copper-light">
                Resume Evidence Calibration
              </h4>
              <p className="text-xs leading-relaxed text-ink">
                {inspectedSkill.status === "matched"
                  ? "Demonstrated in your profile. Ensure at least one quantified project bullet highlights measurable outcomes using this skill."
                  : inspectedSkill.status === "partial"
                  ? "Partially matched via related terminology. Add explicit project context or tool usage to convert this from claimed to demonstrated."
                  : "No direct evidence detected in your resume. Complete the recommended mini-project and add it under your Projects section."}
              </p>
            </div>

            {/* Action Button inside Drawer */}
            {inspectedSkill.status !== "matched" && (
              <button
                type="button"
                onClick={() => {
                  toggleSimulateSkill(inspectedSkill.skill_uri);
                  setInspectedSkillUri(null);
                  setActiveView("simulator");
                }}
                className="w-full rounded-xl bg-copper py-3 text-xs font-bold text-graphite hover:bg-copper-light transition-colors cursor-pointer"
              >
                {simulatedUris.includes(inspectedSkill.skill_uri)
                  ? "Remove from What-If Simulator"
                  : "Simulate Acquiring This Skill →"}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}