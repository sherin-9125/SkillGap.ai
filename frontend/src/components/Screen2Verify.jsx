
import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  CircleDashed,
  Plus,
  Search,
  Sparkles,
  Trash2,
  AlertCircle,
  X,
  LoaderCircle,
  SlidersHorizontal,
  ChevronDown,
  ChevronUp,
  BriefcaseBusiness,
  Target,
  Layers3,
  ShieldCheck,
  RotateCcw,
} from "lucide-react";

import { generateRoadmap, searchSkills } from "../api";

const INITIAL_VISIBLE = 8;

export default function Screen2Verify({
  targetRole1,
  targetRole2,
  initialSkills = [],
  jdSkills = [],
  onBack,
  onRoadmapGenerated,
}) {
  const [skills, setSkills] = useState(initialSkills);

  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState([]);
  const [searching, setSearching] = useState(false);

  const [filter, setFilter] = useState("all");
  const [skillSearch, setSkillSearch] = useState("");
  const [showAll, setShowAll] = useState(false);
  const [showJobSkills, setShowJobSkills] = useState(false);

  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");

  // SEARCH ESCO SKILLS
  useEffect(() => {
    if (searchQuery.trim().length < 2) {
      setSearchResults([]);
      setSearching(false);
      return;
    }

    let active = true;

    const timer = setTimeout(async () => {
      setSearching(true);

      try {
        const data = await searchSkills(searchQuery.trim());

        if (active) {
          const existingUris = new Set(
            skills.map((s) => s.skill_uri)
          );

          setSearchResults(
            (data || []).filter(
              (item) => !existingUris.has(item.skill_uri)
            )
          );
        }
      } catch {
        if (active) setSearchResults([]);
      } finally {
        if (active) setSearching(false);
      }
    }, 300);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [searchQuery, skills]);

  // COUNTS
  const confirmedCount = skills.filter(
    (s) => s.credit >= 1.0
  ).length;

  const reviewCount = skills.length - confirmedCount;

  const manualCount = skills.filter(
    (s) => s.extracted_from === "Added manually"
  ).length;

  const completion = skills.length
    ? Math.round((confirmedCount / skills.length) * 100)
    : 0;

  // FILTER AND SEARCH EXISTING SKILLS
  const filteredSkills = useMemo(() => {
    let result = [...skills];

    if (filter === "confirmed") {
      result = result.filter((s) => s.credit >= 1.0);
    }

    if (filter === "review") {
      result = result.filter((s) => s.credit < 1.0);
    }

    if (skillSearch.trim()) {
      result = result.filter((s) =>
        s.preferred_label
          .toLowerCase()
          .includes(skillSearch.toLowerCase())
      );
    }

    return result;
  }, [skills, filter, skillSearch]);

  const visibleSkills = showAll
    ? filteredSkills
    : filteredSkills.slice(0, INITIAL_VISIBLE);

  // CONFIRM A PARTIAL MATCH
  function handleConfirmSkill(uri) {
    setSkills((prev) =>
      prev.map((s) =>
        s.skill_uri === uri
          ? { ...s, credit: 1.0, match_tier: "exact" }
          : s
      )
    );

    setSuccessMessage("Skill confirmed.");
    setTimeout(() => setSuccessMessage(""), 2000);
  }

  // REMOVE SKILL
  function handleRemoveSkill(uri) {
    setSkills((prev) =>
      prev.filter((s) => s.skill_uri !== uri)
    );
  }

  // ADD MANUAL SKILL
  function handleAddSkill(skillObj) {
    if (
      skills.some(
        (s) => s.skill_uri === skillObj.skill_uri
      )
    ) {
      return;
    }

    setSkills((prev) => [
      {
        skill_uri: skillObj.skill_uri,
        preferred_label: skillObj.preferred_label,
        match_tier: "exact",
        credit: 1.0,
        similarity: 1.0,
        extracted_from: "Added manually",
      },
      ...prev,
    ]);

    setSearchQuery("");
    setSearchResults([]);

    setSuccessMessage(
      `${skillObj.preferred_label} added to your profile.`
    );

    setTimeout(() => setSuccessMessage(""), 2500);
  }

  // GENERATE ROADMAP
  async function handleGenerate() {
    setError("");

    if (!targetRole1?.uri) {
      setError("Your target career is missing. Please return to setup.");
      return;
    }

    setGenerating(true);

    try {
      const payload = {
        targetRole1: targetRole1.uri,
        targetRole2: targetRole2?.uri || null,

        verifiedSkills: skills.map((s) => ({
          skill_uri: s.skill_uri,
          preferred_label: s.preferred_label,
          credit: s.credit,
        })),

        jdSkillUris: jdSkills.map((j) => j.skill_uri),
      };

      const dashboardData = await generateRoadmap(payload);

      onRoadmapGenerated(dashboardData);
    } catch (err) {
      setError(
        err.message || "Failed to generate your career roadmap."
      );
    } finally {
      setGenerating(false);
    }
  }

  return (
    <div className="mx-auto max-w-5xl pb-8">

      {/* TOP NAVIGATION */}
      <div className="mb-7 flex flex-wrap items-center justify-between gap-3">

        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 rounded-xl border border-hairline bg-choc-card px-4 py-2.5 text-xs font-semibold text-ink-muted transition hover:border-copper hover:text-ink"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to setup
        </button>

        <span className="rounded-full border border-hairline bg-choc-surface px-4 py-2 font-mono text-[10px] uppercase tracking-wider text-ink-muted">
          02 / 03 · Skill verification
        </span>
      </div>

      {/* HERO */}
      <div className="mb-7">

        <div className="mb-3 flex items-center gap-2">
          <span className="h-px w-7 bg-copper" />
          <span className="font-mono text-[11px] uppercase tracking-[0.18em] text-copper-light">
            Your career profile
          </span>
        </div>

        <div className="flex flex-wrap items-end justify-between gap-4">

          <div>
            <h1 className="font-serif text-3xl font-semibold tracking-tight text-ink sm:text-4xl">
              Refine your
              <span className="text-copper-light"> skill profile.</span>
            </h1>

            <p className="mt-2 max-w-xl text-sm leading-relaxed text-ink-muted">
              We've identified skills from your experience.
              Review what you know and add anything we've missed.
            </p>
          </div>

          <div className="rounded-xl border border-hairline bg-choc-card px-4 py-3">
            <p className="text-[10px] font-mono uppercase tracking-wider text-ink-subtle">
              Target career
            </p>
            <div className="mt-1 flex items-center gap-2">
              <Target className="h-4 w-4 text-copper-light" />
              <span className="max-w-48 truncate text-sm font-semibold text-ink">
                {targetRole1?.preferred_label}
              </span>
            </div>

            {targetRole2 && (
              <p className="mt-1 text-xs text-ink-muted">
                Compared with {targetRole2.preferred_label}
              </p>
            )}
          </div>

        </div>
      </div>

      {/* PROFILE OVERVIEW */}
      <section className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-3">

        <div className="rounded-xl border border-hairline bg-choc-card p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs text-ink-muted">
              Skills in profile
            </span>
            <Layers3 className="h-4 w-4 text-copper-light" />
          </div>

          <p className="mt-3 font-mono text-3xl font-semibold text-ink">
            {skills.length}
          </p>

          <p className="mt-1 text-[11px] text-ink-subtle">
            Detected and manually added
          </p>
        </div>

        <div className="rounded-xl border border-hairline bg-choc-card p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs text-ink-muted">
              Confirmed by you
            </span>
            <ShieldCheck className="h-4 w-4 text-petrol-light" />
          </div>

          <p className="mt-3 font-mono text-3xl font-semibold text-petrol-light">
            {confirmedCount}
          </p>

          <p className="mt-1 text-[11px] text-ink-subtle">
            Skills you have validated
          </p>
        </div>

        <div className="rounded-xl border border-hairline bg-choc-card p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs text-ink-muted">
              Needs review
            </span>
            <CircleDashed className="h-4 w-4 text-copper-light" />
          </div>

          <p className="mt-3 font-mono text-3xl font-semibold text-copper-light">
            {reviewCount}
          </p>

          <p className="mt-1 text-[11px] text-ink-subtle">
            Partial matches to verify
          </p>
        </div>

      </section>

      {/* VALIDATION PROGRESS */}
      <section className="mb-7 rounded-xl border border-hairline bg-choc-card p-4 sm:p-5">

        <div className="mb-3 flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-ink">
              Profile validation
            </p>
            <p className="mt-1 text-xs text-ink-muted">
              How many skills have you confirmed?
            </p>
          </div>

          <span className="font-mono text-xl font-semibold text-copper-light">
            {completion}%
          </span>
        </div>

        <div className="h-2 overflow-hidden rounded-full bg-choc-hover">
          <div
            className="h-full rounded-full bg-copper transition-all duration-500"
            style={{ width: `${completion}%` }}
          />
        </div>

        <div className="mt-3 flex flex-wrap justify-between gap-2 text-[11px] text-ink-subtle">
          <span>{confirmedCount} confirmed</span>
          <span>{reviewCount} remaining</span>
        </div>

      </section>

      {/* MAIN SKILL WORKSPACE */}
      <section className="rounded-2xl border border-hairline bg-choc-card p-5 sm:p-7">

        <div className="mb-5">
          <div className="flex items-center gap-2">
            <span className="font-mono text-xs text-copper-light">
              01
            </span>
            <h2 className="text-lg font-semibold text-ink">
              Complete your skill profile
            </h2>
          </div>

          <p className="mt-1 text-xs leading-relaxed text-ink-muted">
            Confirm detected skills, remove incorrect matches or add missing skills.
          </p>
        </div>

        {/* MANUAL SKILL SEARCH */}
        <div className="relative mb-6">

          <label className="mb-2 block text-xs font-semibold uppercase tracking-wider text-ink-muted">
            Add a skill
          </label>

          <div className="relative">

            <Search className="absolute left-3.5 top-3.5 h-4 w-4 text-ink-subtle" />

            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search a skill -Python,Git,SQL,Docker,Pytorch..."
              className="w-full rounded-xl border border-hairline bg-choc-surface py-3 pl-10 pr-12 text-sm text-ink outline-none transition placeholder:text-ink-subtle focus:border-copper focus:ring-2 focus:ring-copper/15"
            />

            {searching && (
              <LoaderCircle className="absolute right-3.5 top-3.5 h-4 w-4 animate-spin text-copper" />
            )}

            {searchQuery && !searching && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="absolute right-3 top-3 rounded-md p-0.5 text-ink-subtle hover:text-ink"
              >
                <X className="h-4 w-4" />
              </button>
            )}

          </div>

          {/* SEARCH RESULTS */}
          {searchQuery.trim().length >= 2 && (
            <div className="absolute z-30 mt-2 max-h-64 w-full overflow-y-auto rounded-xl border border-hairline-strong bg-choc-card shadow-2xl">

              {searching ? (
                <div className="flex items-center gap-2 p-4 text-xs text-ink-muted">
                  <LoaderCircle className="h-4 w-4 animate-spin" />
                  Searching skill library...
                </div>
              ) : searchResults.length > 0 ? (
                searchResults.map((item) => (
                  <button
                    key={item.skill_uri}
                    type="button"
                    onClick={() => handleAddSkill(item)}
                    className="flex w-full items-center justify-between gap-3 border-b border-hairline px-4 py-3 text-left transition last:border-0 hover:bg-choc-surface"
                  >
                    <span className="text-sm font-medium text-ink">
                      {item.preferred_label}
                    </span>

                    <span className="flex shrink-0 items-center gap-1 text-xs font-semibold text-copper-light">
                      <Plus className="h-4 w-4" />
                      Add
                    </span>
                  </button>
                ))
              ) : (
                <p className="p-4 text-xs text-ink-muted">
                  No additional matching skills found.
                </p>
              )}

            </div>
          )}

        </div>

        {/* FEEDBACK */}
        {successMessage && (
          <div className="mb-4 flex items-center gap-2 rounded-lg border border-petrol/40 bg-petrol/10 px-3 py-2.5 text-xs text-petrol-light">
            <CheckCircle2 className="h-4 w-4" />
            {successMessage}
          </div>
        )}

        {/* SKILL FILTERS */}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">

          <div>
            <h3 className="text-sm font-semibold text-ink">
              Your skills
            </h3>
            <p className="mt-1 text-xs text-ink-subtle">
              {filteredSkills.length} skills displayed
            </p>
          </div>

          <div className="flex items-center gap-1 rounded-lg border border-hairline bg-choc-surface p-1">

            {[
              { id: "all", label: "All", count: skills.length },
              { id: "review", label: "Review", count: reviewCount },
              { id: "confirmed", label: "Confirmed", count: confirmedCount },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setFilter(item.id);
                  setShowAll(false);
                }}
                className={`rounded-md px-2.5 py-2 text-[11px] font-semibold transition sm:px-3 ${
                  filter === item.id
                    ? "bg-copper text-graphite"
                    : "text-ink-muted hover:text-ink"
                }`}
              >
                {item.label}
                <span className="ml-1 opacity-70">
                  {item.count}
                </span>
              </button>
            ))}

          </div>
        </div>

        {/* LOCAL SKILL SEARCH */}
        <div className="relative mb-4">
          <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-ink-subtle" />

          <input
            type="text"
            value={skillSearch}
            onChange={(e) => {
              setSkillSearch(e.target.value);
              setShowAll(true);
            }}
            placeholder="Find a skill in your profile..."
            className="w-full rounded-lg border border-hairline bg-choc-surface py-2 pl-9 pr-3 text-xs text-ink placeholder:text-ink-subtle outline-none transition focus:border-copper"
          />
        </div>

        {/* SKILL CARDS */}
        {filteredSkills.length === 0 ? (

          <div className="rounded-xl border border-dashed border-hairline-strong bg-choc-surface p-8 text-center">

            <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-choc-card">
              <Search className="h-5 w-5 text-ink-muted" />
            </div>

            <p className="text-sm font-semibold text-ink">
              {skills.length === 0
                ? "Your skill profile is empty"
                : "No matching skills"}
            </p>

            <p className="mt-1 text-xs text-ink-muted">
              {skills.length === 0
                ? "Search above to start adding skills."
                : "Try another search or change your filter."}
            </p>

            {filter !== "all" && (
              <button
                type="button"
                onClick={() => setFilter("all")}
                className="mt-3 text-xs font-semibold text-copper-light hover:underline"
              >
                View all skills
              </button>
            )}

          </div>

        ) : (

          <div className="grid gap-3 sm:grid-cols-2">

            {visibleSkills.map((skill) => {
              const confirmed = skill.credit >= 1.0;

              const source =
                skill.extracted_from ||
                skill.extracted_phrase ||
                "Detected from your experience";

              return (
                <div
                  key={skill.skill_uri}
                  className={`group flex min-w-0 items-center justify-between gap-2 rounded-xl border p-3.5 transition-all ${
                    confirmed
                      ? "border-hairline bg-choc-surface hover:border-petrol-light/60"
                      : "border-dashed border-copper/50 bg-choc-surface hover:border-copper"
                  }`}
                >

                  <div className="min-w-0 flex-1">

                    <div className="flex items-center gap-2">

                      {confirmed ? (
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-petrol-light" />
                      ) : (
                        <CircleDashed className="h-4 w-4 shrink-0 text-copper-light" />
                      )}

                      <p className="truncate text-sm font-semibold text-ink">
                        {skill.preferred_label}
                      </p>

                    </div>

                    <p className="mt-1 truncate pl-6 text-[10px] text-ink-subtle">
                      {source === "Added manually"
                        ? "Added by you"
                        : source}
                    </p>

                    <span
                      className={`ml-6 mt-2 inline-flex rounded-md px-2 py-1 text-[10px] font-semibold ${
                        confirmed
                          ? "bg-petrol/15 text-petrol-light"
                          : "bg-copper/10 text-copper-light"
                      }`}
                    >
                      {confirmed ? "Confirmed" : "Needs review"}
                    </span>

                  </div>

                  <div className="flex shrink-0 items-center gap-1">

                    {!confirmed && (
                      <button
                        type="button"
                        onClick={() => handleConfirmSkill(skill.skill_uri)}
                        title="I have this skill"
                        className="rounded-lg border border-petrol-light/30 p-2 text-petrol-light transition hover:bg-petrol hover:text-white"
                      >
                        <CheckCircle2 className="h-4 w-4" />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => handleRemoveSkill(skill.skill_uri)}
                      title="Remove skill"
                      className="rounded-lg p-2 text-ink-subtle transition hover:bg-burgundy/10 hover:text-burgundy-light"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>

                  </div>

                </div>
              );
            })}

          </div>

        )}

        {/* SHOW MORE */}
        {filteredSkills.length > INITIAL_VISIBLE && (
          <button
            type="button"
            onClick={() => setShowAll(!showAll)}
            className="mt-5 flex w-full items-center justify-center gap-2 rounded-lg border border-hairline py-3 text-xs font-semibold text-ink-muted transition hover:border-copper hover:text-copper-light"
          >
            {showAll ? (
              <>
                Show less
                <ChevronUp className="h-4 w-4" />
              </>
            ) : (
              <>
                Show all {filteredSkills.length} skills
                <ChevronDown className="h-4 w-4" />
              </>
            )}
          </button>
        )}

        {/* EXPLANATION */}
        <div className="mt-6 flex items-start gap-3 rounded-xl border border-hairline bg-choc-surface p-4">
          <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-copper-light" />

          <div>
            <p className="text-xs font-semibold text-ink">
              A quick note about verification
            </p>

            <p className="mt-1 text-xs leading-relaxed text-ink-muted">
              Confirming a skill means it belongs in your profile.
              It doesn't automatically indicate your proficiency level.
              Your roadmap will help identify what you need to develop.
            </p>
          </div>
        </div>

      </section>

      {/* JOB DESCRIPTION PRIORITIES */}
      {jdSkills.length > 0 && (
        <section className="mt-5 overflow-hidden rounded-xl border border-hairline bg-choc-card">

          <button
            type="button"
            onClick={() => setShowJobSkills(!showJobSkills)}
            className="flex w-full items-center justify-between gap-3 p-4 text-left transition hover:bg-choc-surface"
          >
            <div className="flex items-center gap-3">

              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-petrol/15 text-petrol-light">
                <BriefcaseBusiness className="h-5 w-5" />
              </div>

              <div>
                <p className="text-sm font-semibold text-ink">
                  Employer-prioritised skills
                </p>
                <p className="mt-1 text-xs text-ink-muted">
                  {jdSkills.length} skills identified from your job description
                </p>
              </div>

            </div>

            {showJobSkills ? (
              <ChevronUp className="h-4 w-4 text-ink-muted" />
            ) : (
              <ChevronDown className="h-4 w-4 text-ink-muted" />
            )}

          </button>

          {showJobSkills && (
            <div className="flex flex-wrap gap-2 border-t border-hairline p-4">
              {jdSkills.map((jd) => (
                <span
                  key={jd.skill_uri}
                  className="rounded-lg border border-petrol-light/30 bg-petrol/10 px-3 py-2 text-xs font-medium text-petrol-light"
                >
                  {jd.preferred_label}
                </span>
              ))}
            </div>
          )}

        </section>
      )}

      {/* ERROR */}
      {error && (
        <div className="mt-5 flex items-start gap-3 rounded-xl border border-burgundy/40 bg-burgundy/10 p-4 text-sm text-burgundy-light">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          {error}
        </div>
      )}

      {/* BOTTOM ACTION */}
      <div className="sticky bottom-0 z-20 mt-6 border-t border-hairline bg-choc-canvas/95 py-4 backdrop-blur-md">

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">

          <div>
            <p className="text-xs font-semibold text-ink">
              Ready to build your roadmap?
            </p>
            <p className="mt-1 text-[11px] text-ink-muted">
              {skills.length} skills included in your profile
            </p>
          </div>

          <button
            type="button"
            onClick={handleGenerate}
            disabled={generating}
            className="group flex items-center justify-center gap-3 rounded-xl bg-copper px-6 py-3.5 text-sm font-bold text-graphite shadow-lg transition hover:-translate-y-0.5 hover:bg-copper-light disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:translate-y-0"
          >

            {generating ? (
              <>
                <LoaderCircle className="h-4 w-4 animate-spin" />
                Building your roadmap...
              </>
            ) : (
              <>
                Build my career roadmap
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
              </>
            )}

          </button>

        </div>

      </div>

    </div>
  );
}
