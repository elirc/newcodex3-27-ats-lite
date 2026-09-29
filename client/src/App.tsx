import { useState } from "react";

const stages = ["APPLIED", "SCREEN", "INTERVIEW", "OFFER", "HIRED"] as const;
const seedCandidates = [
  { id: "a1", name: "Morgan Lee", role: "Senior Frontend Engineer", stage: "SCREEN" },
  { id: "a2", name: "Sam Patel", role: "Senior Frontend Engineer", stage: "INTERVIEW" }
];

export default function App() {
  const [candidates, setCandidates] = useState(seedCandidates);

  function moveCandidate(id: string, stage: string) {
    setCandidates((current) => current.map((candidate) => candidate.id === id ? { ...candidate, stage } : candidate));
  }

  return (
    <main className="ats-shell">
      <header>
        <h1>Applicant Pipeline</h1>
        <button>New job</button>
      </header>
      <section className="pipeline">
        {stages.map((stage) => (
          <div className="stage" key={stage}>
            <h2>{stage}</h2>
            {candidates.filter((candidate) => candidate.stage === stage).map((candidate) => (
              <article className="candidate" key={candidate.id}>
                <strong>{candidate.name}</strong>
                <span>{candidate.role}</span>
                <button onClick={() => moveCandidate(candidate.id, stages[Math.min(stages.indexOf(stage) + 1, stages.length - 1)]!)}>Advance</button>
              </article>
            ))}
          </div>
        ))}
      </section>
    </main>
  );
}
