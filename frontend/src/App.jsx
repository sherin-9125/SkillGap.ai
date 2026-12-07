
import { useState } from "react";
import { Compass } from "lucide-react";
import Screen1Setup from "./components/Screen1Setup";
import Screen2Verify from "./components/Screen2Verify";
import Screen3Dashboard from "./components/Screen3Dashboard";

const STEPS = [
  { num: 1, label: "Setup" },
  { num: 2, label: "Verify" },
  { num: 3, label: "Dashboard" },
];

export default function App() {
  const [step, setStep] = useState(1);
  const [setupData, setSetupData] = useState(null);
  const [dashboardData, setDashboardData] = useState(null);

  function handleExtractionComplete(data) {
    setSetupData(data);
    setStep(2);
  }

  function handleRoadmapGenerated(data) {
    setDashboardData(data);
    setStep(3);
  }

  function handleReset() {
    setSetupData(null);
    setDashboardData(null);
    setStep(1);
  }

  return (
    <div className="min-h-screen bg-choc-canvas text-ink">

      {/* HEADER */}
      <header className="border-b border-hairline bg-choc-surface">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-3.5 sm:px-6">

          {/* BRAND */}
          <button
            type="button"
            onClick={handleReset}
            className="flex items-center gap-2.5 text-left cursor-pointer group"
          >
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-copper text-graphite transition-all duration-300 group-hover:scale-105 group-hover:bg-copper-light">
              <Compass className="h-5 w-5" />
            </div>

            <span className="font-serif text-lg font-bold tracking-tight text-ink">
              SkillGap<span className="text-copper">.ai</span>
            </span>
          </button>

          {/* PROGRESS INDICATOR */}
          <nav
            aria-label="Progress"
            className="flex items-center gap-1.5 sm:gap-2"
          >
            {STEPS.map((s, idx) => {
              const isCurrent = step === s.num;
              const isCompleted = step > s.num;

              return (
                <div
                  key={s.num}
                  className="flex items-center gap-1.5 sm:gap-2"
                >
                  <div
                    className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition-all duration-300 ${
                      isCurrent
                        ? "bg-copper text-graphite shadow-sm"
                        : isCompleted
                        ? "bg-choc-hover text-petrol-light border border-hairline-strong"
                        : "bg-transparent text-ink-subtle"
                    }`}
                  >
                    <span className="font-mono text-[11px]">
                      0{s.num}
                    </span>
                    <span>{s.label}</span>
                  </div>

                  {idx < STEPS.length - 1 && (
                    <span className="hidden h-px w-3 bg-hairline-strong sm:inline-block" />
                  )}
                </div>
              );
            })}
          </nav>

          {/* VERSION */}
      
        </div>
      </header>

      {/* MAIN CONTENT */}
      <main className="min-h-[calc(100vh-65px)] bg-choc-canvas px-4 py-10 sm:px-6">
        {step === 1 && (
          <Screen1Setup
            onExtractionComplete={handleExtractionComplete}
          />
        )}

        {step === 2 && setupData && (
          <Screen2Verify
            targetRole1={setupData.targetRole1}
            targetRole2={setupData.targetRole2}
            initialSkills={setupData.extractedSkills}
            jdSkills={setupData.jdSkills}
            onBack={() => setStep(1)}
            onRoadmapGenerated={handleRoadmapGenerated}
          />
        )}

        {step === 3 && dashboardData && (
          <Screen3Dashboard
            initialData={dashboardData}
            onReset={handleReset}
          />
        )}
      </main>
    </div>
  );
}
