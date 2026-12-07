
import { useEffect, useRef, useState } from "react";
import {
  BriefcaseBusiness,
  FileText,
  UploadCloud,
  Sparkles,
  Search,
  X,
  AlertCircle,
  CheckCircle2,
  ArrowRight,
  ChevronDown,
  FileCheck2,
  LoaderCircle,
  Plus,
  Code2,
  Database,
  BrainCircuit,
  BarChart3,
} from "lucide-react";

import { extractSkills, searchOccupations } from "../api";

// Suggested roles are shortcuts into the existing ESCO search.
const SUGGESTED_ROLES = [
  { label: "Data Scientist", icon: BarChart3 },
  { label: "ML Engineer", icon: BrainCircuit },
  { label: "Data Analyst", icon: Database },
  { label: "Software Developer", icon: Code2 },
];

function RoleAutocomplete({
  label,
  placeholder="Search a your tech role",
  selectedRole,
  onSelect,
  suggestions = false,
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [open, setOpen] = useState(false);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    if (selectedRole || query.trim().length < 2) {
      setResults([]);
      setOpen(false);
      return;
    }

    let active = true;

    const timer = setTimeout(async () => {
      setSearching(true);

      try {
        const data = await searchOccupations(query.trim());

        if (active) {
          setResults(data || []);
          setOpen(true);
        }
      } catch {
        if (active) {
          setResults([]);
        }
      } finally {
        if (active) setSearching(false);
      }
    }, 300);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query, selectedRole]);

  function chooseRole(role) {
    onSelect(role);
    setQuery("");
    setOpen(false);
  }

  return (
    <div className="space-y-3">
      <label className="block text-xs font-semibold uppercase tracking-wider text-ink-muted">
        {label}
      </label>

      {selectedRole ? (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-copper/50 bg-copper/10 px-4 py-3">
          <div className="flex min-w-0 items-center gap-3">
            <CheckCircle2 className="h-5 w-5 shrink-0 text-copper-light" />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-ink">
                {selectedRole.preferred_label}
              </p>
              <p className="text-xs text-petrol-light">
                Role selected
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onSelect(null)}
            className="rounded-lg p-2 text-ink-muted transition hover:bg-choc-hover hover:text-ink"
            aria-label="Remove selected role"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      ) : (
        <>
          {suggestions && (
            <div className="flex flex-wrap gap-2">
              {SUGGESTED_ROLES.map(({ label: role, icon: Icon }) => (
                <button
                  key={role}
                  type="button"
                  onClick={() => setQuery(role)}
                  className="flex items-center gap-2 rounded-lg border border-hairline bg-choc-surface px-3 py-2 text-xs font-medium text-ink-muted transition hover:border-copper hover:bg-copper/10 hover:text-copper-light"
                >
                  <Icon className="h-3.5 w-3.5" />
                  {role}
                </button>
              ))}
            </div>
          )}

          <div className="relative">
            <Search className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-ink-subtle" />

            <input
              type="text"
              value={query}
              onFocus={() => results.length > 0 && setOpen(true)}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={placeholder}
              className="w-full rounded-xl border border-hairline bg-choc-canvas py-3 pl-10 pr-12 text-sm text-ink placeholder:text-ink-subtle outline-none transition focus:border-copper focus:ring-2 focus:ring-copper/15"
            />

            {searching && (
              <LoaderCircle className="absolute right-3.5 top-3.5 h-4 w-4 animate-spin text-copper" />
            )}

            {open && (
              <div className="absolute z-30 mt-2 max-h-64 w-full overflow-y-auto rounded-xl border border-hairline-strong bg-choc-card shadow-xl">
                {results.length > 0 ? (
                  results.map((role) => (
                    <button
                      key={role.uri}
                      type="button"
                      onClick={() => chooseRole(role)}
                      className="block w-full border-b border-hairline px-4 py-3 text-left transition last:border-0 hover:bg-choc-hover"
                    >
                      <p className="text-sm font-medium text-ink">
                        {role.preferred_label}
                      </p>

                      {role.description && (
                        <p className="mt-1 line-clamp-2 text-xs text-ink-muted">
                          {role.description}
                        </p>
                      )}
                    </button>
                  ))
                ) : (
                  <p className="px-4 py-3 text-xs text-ink-muted">
                    No matching occupations found. Try another search.
                  </p>
                )}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

export default function Screen1Setup({ onExtractionComplete }) {
  const fileInputRef = useRef(null);

  const [inputMode, setInputMode] = useState("pdf");
  const [resumeFile, setResumeFile] = useState(null);
  const [isDragging, setIsDragging] = useState(false);

  const [projectText, setProjectText] = useState("");
  const [targetRole1, setTargetRole1] = useState(null);
  const [targetRole2, setTargetRole2] = useState(null);

  const [showComparison, setShowComparison] = useState(false);
  const [showJobDescription, setShowJobDescription] = useState(false);
  const [jobDescription, setJobDescription] = useState("");

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  function handleFile(file) {
    if (!file) return;

    if (
      file.type !== "application/pdf" &&
      !file.name.toLowerCase().endsWith(".pdf")
    ) {
      setError("Please upload a PDF file.");
      return;
    }

    setError("");
    setResumeFile(file);
  }

  function handleDrop(e) {
    e.preventDefault();
    setIsDragging(false);

    const file = e.dataTransfer.files?.[0];
    handleFile(file);
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");

    if (!targetRole1) {
      setError("Choose a primary career role to continue.");
      return;
    }

    if (inputMode === "pdf" && !resumeFile) {
      setError("Upload your PDF resume before continuing.");
      return;
    }

    if (inputMode === "text" && projectText.trim().length < 15) {
      setError("Please provide at least 15 characters about your experience.");
      return;
    }

    setLoading(true);

    try {
      const data = await extractSkills({
        resumeFile: inputMode === "pdf" ? resumeFile : null,
        projectText: inputMode === "text" ? projectText : null,
        jobDescription,
        targetRole1Uri: targetRole1?.uri,
        targetRole2Uri: targetRole2?.uri,
      });

      onExtractionComplete({
        targetRole1,
        targetRole2,
        extractedSkills: data.extracted_skills || [],
        jdSkills: data.jd_skills || [],
      });
    } catch (err) {
      setError(err.message || "Unable to analyse your profile. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mx-auto max-w-4xl pb-12">

      {/* HERO */}
      <div className="mb-9">
        <div className="mb-5 flex items-center gap-2">
          <span className="h-px w-8 bg-copper" />
          <span className="font-mono text-[11px] uppercase tracking-[0.2em] text-copper-light">
            Career intelligence / 01
          </span>
        </div>

        <h1 className="max-w-2xl font-serif text-3xl font-semibold leading-tight tracking-tight text-ink sm:text-5xl">
          Let's map your
          <span className="text-copper-light"> potential.</span>
        </h1>

        <p className="mt-3 max-w-xl text-sm leading-relaxed text-ink-muted sm:text-base">
          Start with your experience. We'll uncover your existing strengths
          and identify what moves you closer to your target career.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-7">

        {/* ERROR */}
        {error && (
          <div
            role="alert"
            className="flex items-start gap-3 rounded-xl border border-burgundy/50 bg-burgundy/10 p-4 text-sm text-burgundy-light"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            {error}
          </div>
        )}

        {/* SECTION 01: EXPERIENCE */}
        <section className="rounded-2xl border border-hairline bg-choc-card p-5 sm:p-7">

          <div className="mb-5 flex items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <span className="font-mono text-xs text-copper-light">01</span>
                <h2 className="text-base font-semibold text-ink">
                  Your experience
                </h2>
              </div>
              <p className="mt-1 text-xs text-ink-muted">
                Share your resume or enter your work manually.
              </p>
            </div>

            <Sparkles className="h-5 w-5 text-copper-light" />
          </div>

          {/* INPUT MODE SWITCH */}
          <div className="mb-4 inline-flex rounded-xl border border-hairline bg-choc-canvas p-1">
            <button
              type="button"
              onClick={() => setInputMode("pdf")}
              className={`flex items-center gap-2 rounded-lg px-4 py-2.5 text-xs font-semibold transition ${
                inputMode === "pdf"
                  ? "bg-copper text-graphite shadow-sm"
                  : "text-ink-muted hover:text-ink"
              }`}
            >
              <FileText className="h-4 w-4" />
              Upload resume
            </button>

            <button
              type="button"
              onClick={() => setInputMode("text")}
              className={`flex items-center gap-2 rounded-lg px-4 py-2.5 text-xs font-semibold transition ${
                inputMode === "text"
                  ? "bg-copper text-graphite shadow-sm"
                  : "text-ink-muted hover:text-ink"
              }`}
            >
              <FileText className="h-4 w-4" />
              Enter manually
            </button>
          </div>

          {inputMode === "pdf" ? (
            <div>
              <label
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
                className={`flex min-h-48 cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed px-5 py-8 text-center transition-all ${
                  isDragging
                    ? "border-copper bg-copper/10"
                    : resumeFile
                    ? "border-petrol-light bg-petrol/10"
                    : "border-hairline-strong bg-choc-surface hover:border-copper hover:bg-copper/5"
                }`}
              >
                {resumeFile ? (
                  <>
                    <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-petrol/20 text-petrol-light">
                      <FileCheck2 className="h-6 w-6" />
                    </div>

                    <p className="max-w-full break-all text-sm font-semibold text-ink">
                      {resumeFile.name}
                    </p>

                    <p className="mt-1 text-xs text-petrol-light">
                      {(resumeFile.size / 1024).toFixed(1)} KB · Ready to analyse
                    </p>

                    <span className="mt-3 text-xs text-copper-light">
                      Click to replace
                    </span>
                  </>
                ) : (
                  <>
                    <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-xl border border-hairline-strong bg-choc-card text-copper-light">
                      <UploadCloud className="h-6 w-6" />
                    </div>

                    <p className="text-sm font-semibold text-ink">
                      Drop your resume here
                    </p>

                    <p className="mt-1 text-xs text-ink-muted">
                      or browse files from your device
                    </p>

                    <span className="mt-4 rounded-lg border border-hairline px-3 py-1.5 font-mono text-[10px] text-ink-subtle">
                      PDF DOCUMENT
                    </span>
                  </>
                )}

                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,application/pdf"
                  className="hidden"
                  onChange={(e) => handleFile(e.target.files?.[0])}
                />
              </label>
            </div>
          ) : (
            <div className="space-y-2">
              <textarea
                rows={5}
                value={projectText}
                onChange={(e) => setProjectText(e.target.value)}
                placeholder="Describe your projects, technical skills, tools you've used and experience..."
                className="w-full resize-y rounded-xl border border-hairline bg-choc-surface p-4 text-sm leading-relaxed text-ink placeholder:text-ink-subtle outline-none transition focus:border-copper focus:ring-2 focus:ring-copper/15"
              />

              <p className="text-right font-mono text-[10px] text-ink-subtle">
                {projectText.length} characters
              </p>
            </div>
          )}
        </section>

        {/* SECTION 02: CAREER DIRECTION */}
        <section className="rounded-2xl border border-hairline bg-choc-card p-5 sm:p-7">

          <div className="mb-5">
            <div className="flex items-center gap-2">
              <span className="font-mono text-xs text-copper-light">02</span>
              <h2 className="text-base font-semibold text-ink">
                Define your career direction
              </h2>
            </div>

            <p className="mt-1 text-xs text-ink-muted">
              Choose your target career. We'll measure your readiness against it.
            </p>
          </div>

          <RoleAutocomplete
            label="Primary target role *"
            placeholder="Search for a career..."
            selectedRole={targetRole1}
            onSelect={setTargetRole1}
            suggestions
          />

          {/* SECOND ROLE */}
          <div className="mt-5">
            {!showComparison ? (
              <button
                type="button"
                onClick={() => setShowComparison(true)}
                className="flex items-center gap-2 text-xs font-semibold text-copper-light transition hover:text-copper"
              >
                <Plus className="h-4 w-4" />
                Compare another career
                <span className="font-normal text-ink-subtle">
                  (optional)
                </span>
              </button>
            ) : (
              <div className="space-y-3 rounded-xl border border-hairline bg-choc-surface p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-ink">
                    Second career comparison
                  </span>

                  <button
                    type="button"
                    onClick={() => {
                      setShowComparison(false);
                      setTargetRole2(null);
                    }}
                    className="rounded-md p-1 text-ink-muted hover:bg-choc-hover hover:text-ink"
                    aria-label="Close career comparison"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <RoleAutocomplete
                  label="Compare with"
                  placeholder="Search another career..."
                  selectedRole={targetRole2}
                  onSelect={setTargetRole2}
                />
              </div>
            )}
          </div>
        </section>

        {/* SECTION 03: JOB DESCRIPTION */}
        <section className="rounded-2xl border border-hairline bg-choc-card p-5 sm:p-7">

          <button
            type="button"
            onClick={() => setShowJobDescription(!showJobDescription)}
            className="flex w-full items-center justify-between gap-3 text-left"
          >
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-petrol/15 text-petrol-light">
                <BriefcaseBusiness className="h-5 w-5" />
              </div>

              <div>
                <h2 className="text-sm font-semibold text-ink">
                  Have a specific job in mind?
                </h2>
                <p className="mt-1 text-xs text-ink-muted">
                  Add its requirements to prioritise employer skills.
                </p>
              </div>
            </div>

            <ChevronDown
              className={`h-5 w-5 shrink-0 text-ink-muted transition-transform ${
                showJobDescription ? "rotate-180" : ""
              }`}
            />
          </button>

          {showJobDescription && (
            <div className="mt-5 space-y-2">
              <textarea
                rows={5}
                value={jobDescription}
                onChange={(e) => setJobDescription(e.target.value)}
                placeholder="Paste the job description here..."
                className="w-full rounded-xl border border-hairline bg-choc-surface p-4 text-sm leading-relaxed text-ink placeholder:text-ink-subtle outline-none transition focus:border-petrol-light focus:ring-2 focus:ring-petrol/15"
              />

              <p className="text-xs text-ink-subtle">
                Employer-specific skills will be considered during analysis.
              </p>
            </div>
          )}
        </section>

        {/* SUBMIT */}
        <div className="space-y-3 pt-1">
          <button
            type="submit"
            disabled={loading}
            className="group flex w-full items-center justify-center gap-3 rounded-xl bg-copper px-5 py-4 text-sm font-bold text-graphite shadow-lg shadow-black/10 transition-all hover:-translate-y-0.5 hover:bg-copper-light hover:shadow-xl disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:translate-y-0"
          >
            {loading ? (
              <>
                <LoaderCircle className="h-5 w-5 animate-spin" />
                Analysing your profile...
              </>
            ) : (
              <>
                Analyse my career readiness
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
              </>
            )}
          </button>

          <p className="text-center text-[11px] text-ink-subtle">
            Your experience will be mapped against your selected career.
          </p>
        </div>

      </form>
    </div>
  );
}
