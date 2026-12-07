const API_BASE = "http://127.0.0.1:8000/api";

async function handleResponse(res) {
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const errData = await res.json();
      if (errData.detail) message = errData.detail;
    } catch {
      // ignore non-JSON errors
    }
    throw new Error(message);
  }
  return res.json();
}

export async function searchOccupations(query) {
  const res = await fetch(
    `${API_BASE}/occupations/search?q=${encodeURIComponent(query)}`
  );
  return handleResponse(res);
}

export async function searchSkills(query) {
  const res = await fetch(
    `${API_BASE}/skills/search?q=${encodeURIComponent(query)}`
  );
  return handleResponse(res);
}

export async function extractSkills({
  resumeFile,
  projectText,
  jobDescription,
  targetRole1Uri,
  targetRole2Uri,
}) {
  const formData = new FormData();
  if (resumeFile) formData.append("resume_file", resumeFile);
  if (projectText?.trim()) formData.append("project_text", projectText.trim());
  if (jobDescription?.trim())
    formData.append("job_description", jobDescription.trim());
  if (targetRole1Uri) formData.append("target_role_1", targetRole1Uri);
  if (targetRole2Uri) formData.append("target_role_2", targetRole2Uri);

  const res = await fetch(`${API_BASE}/extract-skills`, {
    method: "POST",
    body: formData,
  });
  return handleResponse(res);
}

export async function generateRoadmap({
  targetRole1,
  targetRole2,
  verifiedSkills,
  jdSkillUris,
}) {
  const res = await fetch(`${API_BASE}/roadmap/generate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      target_role_1: targetRole1,
      target_role_2: targetRole2 || null,
      verified_skills: verifiedSkills,
      jd_skill_uris: jdSkillUris,
    }),
  });
  return handleResponse(res);
}

export async function toggleRoadmapSkill(sessionId, skillUri) {
  const res = await fetch(`${API_BASE}/roadmap/${sessionId}/toggle-skill`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ skill_uri: skillUri }),
  });
  return handleResponse(res);
}

export async function submitRoleFeedback({ occupationUri, isHelpful, peerTip }) {
  const res = await fetch(`${API_BASE}/feedback`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      occupation_uri: occupationUri,
      is_helpful: isHelpful,
      peer_tip: peerTip?.trim() || null,
    })
  });
  return handleResponse(res);
}

export async function fetchRoleFeedback(occupationUri) {
  const res = await fetch(
    `${API_BASE}/feedback/${encodeURIComponent(occupationUri)}`
  );
  return handleResponse(res);
}