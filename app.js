const STORAGE_KEY = 'ciq_key';
const MEMORY_KEY = 'ciq_memory_v1';
const CLOUD_URL_KEY = 'ciq_cloud_url';
const CLOUD_TOKEN_KEY = 'ciq_cloud_token';

const STOPWORDS = new Set([
  'the','and','for','with','that','this','from','your','you','are','our','their','about','into','across','will','have','has','had','job','role','company','team','work','working','skills','skill','experience','experiences','responsibilities','requirements','preferred','preferreds','description','resume','candidate','candidates','ability','able','strong','good','great','best','more','less','than','can','could','should','would','must','may','etc','etc.','using','use','used','based','within','across','into','while','then','than','also','etc'
]);

const ATS_GENERIC_WORDS = new Set([
  'looking', 'seeking', 'engineer', 'developer', 'software', 'frontend', 'back-end', 'backend', 'fullstack', 'full-stack',
  'position', 'opportunity', 'opportunities', 'role', 'team', 'work', 'candidate', 'candidates', 'experience', 'experiences'
]);

const DEFAULT_MEMORY = {
  preferredRoles: [],
  preferredCompanies: [],
  preferredLocations: [],
  preferredSkills: [],
  savedJobs: [],
  recentSearches: [],
  recentJobClicks: [],
  atsHistory: [],
  cloud: { enabled: false, url: '', token: '' },
  lastUpdated: null
};

const state = {
  apiKey: localStorage.getItem(STORAGE_KEY) || '',
  activePage: 'research',
  selectedTypes: new Set(['behavioral', 'technical', 'situational', 'cultural']),
  selectedWork: new Set(['remote', 'hybrid', 'onsite']),
  memory: loadMemory(),
  currentJobs: [],
  currentRecommendations: [],
  currentAts: null
};

const $ = (id) => document.getElementById(id);
const escapeHtml = (value = '') =>
  String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

function cloneMemory() {
  return JSON.parse(JSON.stringify(DEFAULT_MEMORY));
}

function loadMemory() {
  try {
    const raw = localStorage.getItem(MEMORY_KEY);
    if (!raw) return cloneMemory();
    const parsed = JSON.parse(raw);
    return {
      ...cloneMemory(),
      ...parsed,
      preferredRoles: Array.isArray(parsed.preferredRoles) ? parsed.preferredRoles : [],
      preferredCompanies: Array.isArray(parsed.preferredCompanies) ? parsed.preferredCompanies : [],
      preferredLocations: Array.isArray(parsed.preferredLocations) ? parsed.preferredLocations : [],
      preferredSkills: Array.isArray(parsed.preferredSkills) ? parsed.preferredSkills : [],
      recentSearches: Array.isArray(parsed.recentSearches) ? parsed.recentSearches : [],
      savedJobs: Array.isArray(parsed.savedJobs) ? parsed.savedJobs : [],
      cloud: parsed.cloud || { enabled: false, url: '', token: '' },
      recentJobClicks: Array.isArray(parsed.recentJobClicks) ? parsed.recentJobClicks : [],
      atsHistory: Array.isArray(parsed.atsHistory) ? parsed.atsHistory : []
    };
  } catch {
    return cloneMemory();
  }
}

function saveMemory() {
  state.memory.lastUpdated = new Date().toISOString();
  localStorage.setItem(MEMORY_KEY, JSON.stringify(state.memory));
  updateMemoryBadge();
  syncMemorySummary();
  // if cloud configured, try background sync
  if (state.memory.cloud && state.memory.cloud.enabled && state.memory.cloud.url) {
    setTimeout(() => { syncToCloud(); }, 60);
  }
}

function pushUnique(list, value, limit = 8) {
  const item = String(value || '').trim();
  if (!item) return list;
  const normalized = item.toLowerCase();
  const next = list.filter((entry) => String(entry).trim().toLowerCase() !== normalized);
  next.unshift(item);
  return next.slice(0, limit);
}

function rememberPreference(kind, value) {
  const key = value && String(value).trim();
  if (!key) return;
  if (kind === 'role') state.memory.preferredRoles = pushUnique(state.memory.preferredRoles, key);
  if (kind === 'company') state.memory.preferredCompanies = pushUnique(state.memory.preferredCompanies, key);
  if (kind === 'location') state.memory.preferredLocations = pushUnique(state.memory.preferredLocations, key);
  if (kind === 'skill') state.memory.preferredSkills = pushUnique(state.memory.preferredSkills, key);
}

function rememberSearch(context = {}) {
  const search = {
    role: String(context.role || '').trim(),
    company: String(context.company || '').trim(),
    location: String(context.location || '').trim(),
    seniority: context.seniority || '',
    skills: String(context.skills || '').trim(),
    focus: String(context.focus || '').trim(),
    module: context.module || 'jobs',
    timestamp: new Date().toISOString()
  };

  state.memory.recentSearches.unshift(search);
  state.memory.recentSearches = state.memory.recentSearches.slice(0, 12);

  rememberPreference('role', search.role);
  rememberPreference('company', search.company);
  rememberPreference('location', search.location);
  search.skills.split(/[,/|\n]/).forEach((skill) => rememberPreference('skill', skill));

  saveMemory();
}

function rememberJobClick(job, reason = 'apply click') {
  if (!job) return;
  state.memory.recentJobClicks.unshift({
    title: job.title || '',
    company: job.company || '',
    location: job.location || '',
    work_type: job.work_type || '',
    reason,
    timestamp: new Date().toISOString()
  });
  state.memory.recentJobClicks = state.memory.recentJobClicks.slice(0, 20);
  rememberPreference('company', job.company || '');
  rememberPreference('location', job.location || '');
  (job.tags || []).slice(0, 3).forEach((tag) => rememberPreference('skill', tag));
  saveMemory();
}

function rememberAts(assessment) {
  if (!assessment) return;
  state.memory.atsHistory.unshift({
    score: assessment.score,
    coverage: assessment.coverage,
    missingKeywords: assessment.missingKeywords,
    timestamp: new Date().toISOString()
  });
  state.memory.atsHistory = state.memory.atsHistory.slice(0, 10);
  saveMemory();
}

function updateMemoryBadge() {
  const badge = $('memory-badge');
  if (!badge) return;
  const lastSearch = state.memory.recentSearches[0];
  if (!state.memory.recentSearches.length) {
    badge.textContent = 'Memory idle';
    return;
  }
  const role = lastSearch?.role || 'role';
  const company = lastSearch?.company || 'company';
  badge.textContent = `Remembering ${role}${company ? ` @ ${company}` : ''}`;
}

function hydrateSharedContextFromMemory() {
  const last = state.memory.recentSearches[0];
  if (last?.role && !$('shared-role').value) $('shared-role').value = last.role;
  if (last?.company && !$('shared-company').value) $('shared-company').value = last.company;
  if (last?.location && !$('shared-location').value) $('shared-location').value = last.location;
  if (last?.seniority && !$('shared-seniority').value) $('shared-seniority').value = last.seniority;
}

function resetMemory() {
  state.memory = cloneMemory();
  localStorage.removeItem(MEMORY_KEY);
  updateMemoryBadge();
  syncMemorySummary();
  hydrateSharedContextFromMemory();
  state.currentJobs = [];
  state.currentRecommendations = [];
  state.currentAts = null;
}

function normalizeText(value = '') {
  return String(value).toLowerCase().replace(/[^a-z0-9+.#\s-]/g, ' ');
}

function tokenize(value = '') {
  return normalizeText(value)
    .split(/\s+/)
    .map((word) => word.trim())
    .filter((word) => word && word.length > 2 && !STOPWORDS.has(word));
}

function extractJobKeywords(text) {
  const words = tokenize(text);
  const freq = new Map();
  words.forEach((word) => freq.set(word, (freq.get(word) || 0) + 1));
  return [...freq.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([word]) => word)
    .filter((word) => !ATS_GENERIC_WORDS.has(word))
    .slice(0, 18);
}

function analyzeAts(resume, jobDescription) {
  const resumeText = normalizeText(resume);
  const jdKeywords = extractJobKeywords(jobDescription);
  const matched = jdKeywords.filter((keyword) => resumeText.includes(keyword));
  const coverage = jdKeywords.length ? Math.round((matched.length / jdKeywords.length) * 100) : 0;

  const lines = String(resume || '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const hasBullets = /(^[-•*]\s+)|(^\d+[.)]\s+)/m.test(resume);
  const sectionHits = ['experience', 'skills', 'education', 'projects', 'summary', 'certifications']
    .filter((section) => new RegExp(`^${section}[:\\s]`, 'mi').test(resume));
  const longParagraphs = lines.filter((line) => line.length > 240).length;

  let score = Math.round(coverage * 0.65);
  if (hasBullets) score += 14;
  if (sectionHits.length >= 3) score += 14;
  if (sectionHits.length >= 4) score += 4;
  if (longParagraphs === 0) score += 6;
  if (resume.length > 800 && resume.length < 6500) score += 4;

  const formattingRisks = [];
  if (!hasBullets) formattingRisks.push('Use bullets for experience sections so ATS parsers can read achievements cleanly.');
  if (sectionHits.length < 3) formattingRisks.push('Add standard headings like Experience, Skills, and Education.');
  if (longParagraphs > 0) formattingRisks.push('Break long paragraphs into shorter bullets.');
  if (!/skills?/i.test(resume)) formattingRisks.push('Add a clear skills section to improve keyword matching.');

  const missingKeywords = jdKeywords.filter((keyword) => !matched.includes(keyword)).slice(0, 8);
  const suggestions = [];
  if (missingKeywords.length) suggestions.push(`Add these keywords naturally where truthful: ${missingKeywords.slice(0, 5).join(', ')}.`);
  if (coverage < 50) suggestions.push('Your resume may be under-matched for this role; align more bullets with the job language.');
  if (coverage >= 50) suggestions.push('You have a decent keyword match. Tighten the summary and top bullets for even better ATS fit.');

  score = Math.max(0, Math.min(100, score));

  return {
    score,
    coverage,
    matchedKeywords: matched,
    missingKeywords,
    formattingRisks,
    suggestions,
    sectionHits,
    hasBullets
  };
}

function scoreJobForUser(job, context = {}) {
  const jobTitle = normalizeText(job.title || '');
  const company = normalizeText(job.company || '');
  const location = normalizeText(job.location || '');
  const role = normalizeText(context.role || '');
  const skills = tokenize(context.skills || '');
  const currentPrefs = {
    roles: state.memory.preferredRoles.flatMap(tokenize),
    companies: state.memory.preferredCompanies.map((entry) => normalizeText(entry)),
    locations: state.memory.preferredLocations.map((entry) => normalizeText(entry)),
    skills: state.memory.preferredSkills.flatMap(tokenize),
    clickedCompanies: state.memory.recentJobClicks.map((click) => normalizeText(click.company))
  };

  let score = 0;
  const reasons = [];

  const roleTokens = [...new Set([...tokenize(role), ...currentPrefs.roles])].filter(Boolean);
  const matchingRoleTokens = roleTokens.filter((token) => jobTitle.includes(token));
  if (matchingRoleTokens.length) {
    score += 20;
    reasons.push(`matches your role interest: ${matchingRoleTokens.slice(0, 2).join(', ')}`);
  }

  const memorySkillMatches = [...new Set([...skills, ...currentPrefs.skills])].filter((skill) => {
    const normalized = normalizeText(skill);
    return normalized && (jobTitle.includes(normalized) || normalizeText((job.tags || []).join(' ')).includes(normalized));
  });
  if (memorySkillMatches.length) {
    score += Math.min(25, memorySkillMatches.length * 7);
    reasons.push(`shares skills like ${memorySkillMatches.slice(0, 3).join(', ')}`);
  }

  const companyHit = [...currentPrefs.companies, ...currentPrefs.clickedCompanies].some((preferred) => preferred && company.includes(preferred));
  if (companyHit) {
    score += 16;
    reasons.push('matches a company you have already shown interest in');
  }

  const locationHit = currentPrefs.locations.some((preferred) => preferred && location.includes(preferred));
  if (locationHit) {
    score += 10;
    reasons.push('fits your remembered location preference');
  }

  const workType = String(job.work_type || '').toLowerCase();
  if (context.workTypes?.includes(workType)) {
    score += 8;
    reasons.push('matches your work-type preference');
  }

  const level = String(job.level || '').toLowerCase();
  if (level && String(context.seniority || '').toLowerCase().includes(level)) {
    score += 8;
  }

  if (!reasons.length) reasons.push('broadly adjacent to your target role');

  return {
    score: Math.min(100, score),
    reasons: reasons.slice(0, 3)
  };
}

function getRecommendationSet(jobs = [], context = {}) {
  return [...jobs]
    .map((job, index) => {
      const rating = scoreJobForUser(job, context);
      return {
        ...job,
        _index: index,
        _score: rating.score,
        _reasons: rating.reasons
      };
    })
    .sort((a, b) => b._score - a._score);
}

/* Saved jobs helpers */
function isJobSaved(job) {
  if (!job) return false;
  const id = (job.apply_url || job.title + '|' + job.company || '').trim();
  return state.memory.savedJobs.some((s) => (s._id || '') === id);
}

function toggleSaveJob(job) {
  if (!job) return;
  const id = (job.apply_url || job.title + '|' + job.company || '').trim();
  const existing = state.memory.savedJobs.findIndex((s) => (s._id || '') === id);
  if (existing >= 0) {
    state.memory.savedJobs.splice(existing, 1);
  } else {
    const toSave = { _id: id, title: job.title || '', company: job.company || '', location: job.location || '', saved_at: new Date().toISOString(), payload: job };
    state.memory.savedJobs.unshift(toSave);
  }
  state.memory.savedJobs = state.memory.savedJobs.slice(0, 50);
  saveMemory();
  renderSavedJobs();
}

function renderSavedJobs() {
  const list = $('saved-jobs-list');
  if (!list) return;
  const items = state.memory.savedJobs || [];
  if (!items.length) {
    list.innerHTML = `<div class="item-card small-copy">No saved jobs yet.</div>`;
    return;
  }
  list.innerHTML = items.map((s, idx) => `
    <div class="item-card">
      <div class="item-head">
        <div><h3>${escapeHtml(s.title)}</h3><p class="small-copy">${escapeHtml(s.company)} · ${escapeHtml(s.location || '')}</p></div>
        <div style="display:flex;flex-direction:column;gap:6px;align-items:flex-end;">
          <button class="btn-secondary btn-small unsave-job" data-saved-index="${idx}">Remove</button>
          <a class="btn-primary btn-small" href="${escapeHtml(s.payload?.apply_url || '#')}" target="_blank" rel="noreferrer">Apply</a>
        </div>
      </div>
    </div>
  `).join('');
}

function bindSaveActions() {
  // Delegated handler for save buttons inside job output
  $('job-output').addEventListener('click', (ev) => {
    const save = ev.target.closest('.save-job');
    if (save) {
      const idx = Number(save.dataset.jobIndex);
      const job = state.currentJobs[idx];
      toggleSaveJob(job);
      save.textContent = isJobSaved(job) ? 'Saved' : 'Save';
      return;
    }
    const unsave = ev.target.closest('.unsave-job');
    if (unsave) {
      const idx = Number(unsave.dataset.savedIndex);
      if (Number.isFinite(idx)) {
        state.memory.savedJobs.splice(idx, 1);
        saveMemory();
        renderSavedJobs();
      }
    }
  });
}

/* Proactive recommendations */
function computeProactiveRecommendations() {
  // Lightweight proactive recs from saved jobs and recent searches
  const recs = [];
  const saved = state.memory.savedJobs || [];
  if (saved.length) {
    recs.push(...saved.slice(0, 3).map((s) => `${s.title} @ ${s.company}`));
  }
  const lastSearch = state.memory.recentSearches[0];
  if (lastSearch) recs.push(`${lastSearch.role} @ ${lastSearch.company || 'various'}`);
  // Fill from recent job clicks
  const clicks = state.memory.recentJobClicks || [];
  if (clicks.length) recs.push(...clicks.slice(0, 2).map((c) => `${c.title} @ ${c.company}`));
  state.currentProactive = recs.slice(0, 5);
  showProactiveRecs();
}

function showProactiveRecs() {
  const el = $('proactive-list');
  if (!el) return;
  if (!state.currentProactive || !state.currentProactive.length) {
    el.textContent = 'No recommendations yet — run a search or save jobs to get proactive matches.';
    return;
  }
  el.innerHTML = state.currentProactive.map((r) => `<span class="tag" style="margin-right:8px;">${escapeHtml(r)}</span>`).join(' ');
}

/* Cloud sync adapter (basic client-side) */
function openCloudModal() {
  $('cloud-modal').classList.add('open');
  $('cloud-url-input').value = localStorage.getItem(CLOUD_URL_KEY) || '';
  $('cloud-token-input').value = localStorage.getItem(CLOUD_TOKEN_KEY) || '';
}

function closeCloudModal() {
  $('cloud-modal').classList.remove('open');
}

async function saveCloudConfig() {
  const url = $('cloud-url-input').value.trim();
  const token = $('cloud-token-input').value.trim();
  localStorage.setItem(CLOUD_URL_KEY, url);
  localStorage.setItem(CLOUD_TOKEN_KEY, token);
  state.memory.cloud = { enabled: !!url, url, token };
  saveMemory();
  if (url) await syncToCloud();
  closeCloudModal();
}

function disableCloud() {
  localStorage.removeItem(CLOUD_URL_KEY);
  localStorage.removeItem(CLOUD_TOKEN_KEY);
  state.memory.cloud = { enabled: false, url: '', token: '' };
  saveMemory();
  closeCloudModal();
}

async function syncToCloud() {
  try {
    const cfg = state.memory.cloud || {};
    if (!cfg || !cfg.url) return;
    const resp = await fetch(cfg.url, {
      method: 'POST',
      headers: Object.assign({ 'Content-Type': 'application/json' }, cfg.token ? { Authorization: cfg.token } : {}),
      body: JSON.stringify({ memory: state.memory })
    });
    if (!resp.ok) {
      console.warn('Cloud sync failed', resp.status);
    }
  } catch (e) {
    console.warn('Cloud sync error', e.message);
  }
}

async function pullFromCloud() {
  try {
    const url = localStorage.getItem(CLOUD_URL_KEY);
    const token = localStorage.getItem(CLOUD_TOKEN_KEY);
    if (!url) return;
    const resp = await fetch(url, { method: 'GET', headers: token ? { Authorization: token } : {} });
    if (!resp.ok) return;
    const data = await resp.json();
    if (data?.memory) {
      state.memory = Object.assign(cloneMemory(), data.memory);
      saveMemory();
      renderSavedJobs();
      computeProactiveRecommendations();
    }
  } catch (e) {
    console.warn('Pull from cloud error', e.message);
  }
}


function setStatus(el, message) {
  el.textContent = message;
  el.style.display = message ? 'block' : 'none';
}

function setLoading(prefix, isLoading) {
  $(prefix + '-loading').classList.toggle('hidden', !isLoading);
  $(prefix + '-btn').disabled = isLoading;
}

function openApiModal() {
  $('api-modal').classList.add('open');
  $('api-key-input').value = state.apiKey;
  setTimeout(() => $('api-key-input').focus(), 20);
}

function closeApiModal() {
  $('api-modal').classList.remove('open');
}

function saveApiKey() {
  const key = $('api-key-input').value.trim();
  if (!key) return;
  state.apiKey = key;
  localStorage.setItem(STORAGE_KEY, key);
  $('api-status').textContent = '✓ API connected';
  $('api-status').classList.add('connected');
  closeApiModal();
}

async function callGemini(prompt) {
  if (!state.apiKey) {
    openApiModal();
    throw new Error('Connect your Gemini API key first.');
  }

  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${state.apiKey}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.7,
          maxOutputTokens: 2600
        }
      })
    }
  );

  if (!response.ok) {
    let message = `API error ${response.status}`;
    try {
      const data = await response.json();
      message = data?.error?.message || message;
    } catch {
      // ignore
    }
    if (/API key|API_KEY_INVALID/i.test(message)) {
      throw new Error('Invalid API key. Please reconnect.');
    }
    throw new Error(message);
  }

  const data = await response.json();
  const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  return raw.replace(/```json\n?/g, '').replace(/```/g, '').trim();
}

function updateApiStatus() {
  if (state.apiKey) {
    $('api-status').textContent = '✓ API connected';
    $('api-status').classList.add('connected');
  }
}

function bindTabs() {
  document.querySelectorAll('.tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      state.activePage = tab.dataset.page;
      document.querySelectorAll('.tab').forEach((node) => node.classList.remove('active'));
      document.querySelectorAll('.page').forEach((node) => node.classList.remove('active'));
      tab.classList.add('active');
      $('page-' + state.activePage).classList.add('active');
    });
  });
}

function bindChips(containerSelector, fieldName) {
  document.querySelectorAll(containerSelector + ' .chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      chip.classList.toggle('sel');
      const key = chip.dataset[fieldName];
      const set = fieldName === 'type' ? state.selectedTypes : state.selectedWork;
      if (set.has(key)) {
        set.delete(key);
      } else {
        set.add(key);
      }
    });
  });
}

function getSharedContext() {
  return {
    role: $('shared-role').value.trim(),
    company: $('shared-company').value.trim(),
    location: $('shared-location').value.trim(),
    seniority: $('shared-seniority').value
  };
}

function renderResearch(data) {
  const brief = data.company_brief || {};
  const bullets = data.key_points || [];
  const competitors = data.competitors || [];
  const html = `
    <div class="result-shell">
      <div class="result-meta-grid">
        <div class="meta-card"><span>Company vibe</span><strong>${escapeHtml(brief.vibe || '—')}</strong></div>
        <div class="meta-card"><span>Interview style</span><strong>${escapeHtml(brief.interview_style || '—')}</strong></div>
        <div class="meta-card"><span>What they value</span><strong>${escapeHtml(brief.values || '—')}</strong></div>
        <div class="meta-card"><span>Application tip</span><strong>${escapeHtml(brief.tip || '—')}</strong></div>
      </div>
      <div class="result-list">
        ${(bullets.length ? bullets : [brief.summary || 'No summary returned']).map((item) => `
          <div class="item-card"><div class="item-head"><div><h3>${escapeHtml(item.title || 'Insight')}</h3><p>${escapeHtml(item.text || item)}</p></div></div></div>
        `).join('')}
      </div>
      <div class="item-card">
        <div class="item-head">
          <div>
            <h3>Competitors / peers</h3>
            <p>${escapeHtml(competitors.length ? competitors.join(', ') : '—')}</p>
          </div>
        </div>
      </div>
    </div>
  `;
  $('research-output').classList.remove('empty');
  $('research-output').innerHTML = html;
}

function renderQuestions(data) {
  const insights = data.company_insights || {};
  const questions = data.questions || [];
  const html = `
    <div class="result-shell">
      <div class="result-meta-grid">
        <div class="meta-card"><span>Rounds</span><strong>${escapeHtml(insights.rounds || '—')}</strong></div>
        <div class="meta-card"><span>Key focus</span><strong>${escapeHtml(insights.key_focus || '—')}</strong></div>
        <div class="meta-card"><span>Tip</span><strong>${escapeHtml(insights.tip || '—')}</strong></div>
        <div class="meta-card"><span>Interview style</span><strong>${escapeHtml(insights.interview_style || '—')}</strong></div>
      </div>
      <div class="result-list">
        ${questions.map((q, index) => {
          const badgeClass = q.type || 'behavioral';
          return `
            <div class="item-card">
              <div class="q-head">
                <div>
                  <h3>Q${index + 1}. ${escapeHtml(q.question || '')}</h3>
                  <p class="small-copy">${escapeHtml(q.why_asked || '')}</p>
                </div>
                <div class="tag ${badgeClass}">${escapeHtml(q.difficulty || 'medium')} · ${escapeHtml(q.type || 'behavioral')}</div>
              </div>
              <div class="tag-row">
                <span class="tag ${badgeClass}">${escapeHtml(q.type || 'behavioral')}</span>
              </div>
              <p class="subtle" style="margin-top:10px;"><strong>How to answer:</strong> ${escapeHtml(q.hint || '')}</p>
              ${q.sample_answer_start ? `<div class="sample">${escapeHtml(q.sample_answer_start)}</div>` : ''}
            </div>
          `;
        }).join('')}
      </div>
    </div>
  `;
  $('prep-output').classList.remove('empty');
  $('prep-output').innerHTML = html;
}

function renderResume(text, ats = null) {
  const assessment = ats || state.currentAts;
  const score = assessment?.score ?? 0;
  const coverage = assessment?.coverage ?? 0;
  const missing = assessment?.missingKeywords || [];
  const risks = assessment?.formattingRisks || [];
  const suggestions = assessment?.suggestions || [];

  $('resume-output').classList.remove('empty');
  $('resume-output').innerHTML = `
    <div class="result-shell">
      <div class="result-meta-grid">
        <div class="meta-card"><span>ATS score</span><strong>${score}/100</strong></div>
        <div class="meta-card"><span>Keyword coverage</span><strong>${coverage}%</strong></div>
        <div class="meta-card"><span>Missing keywords</span><strong>${missing.length ? missing.slice(0, 4).join(', ') : 'None obvious'}</strong></div>
        <div class="meta-card"><span>Format risk</span><strong>${risks.length ? risks[0] : 'Low'}</strong></div>
      </div>
      <div class="item-card">
        <div class="item-head">
          <div>
            <h3>ATS insights</h3>
            <p class="small-copy">${suggestions.length ? suggestions[0] : 'Your resume is reasonably aligned. Fine-tune the top bullets and summary for the best ATS fit.'}</p>
          </div>
        </div>
        ${missing.length ? `<div class="tag-row">${missing.slice(0, 6).map((keyword) => `<span class="tag">${escapeHtml(keyword)}</span>`).join('')}</div>` : ''}
      </div>
      ${risks.length ? `
        <div class="item-card">
          <h3>Formatting risks</h3>
          <div class="result-list">${risks.map((risk) => `<div class="item-card" style="padding:12px 14px;"><p class="small-copy" style="margin:0;">${escapeHtml(risk)}</p></div>`).join('')}</div>
        </div>
      ` : ''}
      <div class="item-card resume-block">${escapeHtml(text)}</div>
    </div>
  `;
}

function renderJobs(data, role, context = {}) {
  const insights = data.search_insights || {};
  const jobs = getRecommendationSet(data.jobs || [], context);
  state.currentJobs = jobs;
  state.currentRecommendations = jobs.slice(0, 3);
  const html = `
    <div class="result-shell">
      <div class="result-meta-grid">
        <div class="meta-card"><span>Market summary</span><strong>${escapeHtml(insights.market_summary || '—')}</strong></div>
        <div class="meta-card"><span>Average salary</span><strong>${escapeHtml(insights.avg_salary || '—')}</strong></div>
        <div class="meta-card"><span>Top skill</span><strong>${escapeHtml(insights.top_skill || '—')}</strong></div>
        <div class="meta-card"><span>Apply strategy</span><strong>${escapeHtml(insights.timing || '—')}</strong></div>
      </div>
      <div class="item-card">
        <div class="item-head">
          <div>
            <h3>Recommended for you</h3>
            <p class="small-copy">Ranked from your remembered role, location, skills, and recent search behavior.</p>
          </div>
        </div>
        <div class="result-list" style="margin-top:12px;">
          ${jobs.slice(0, 3).map((job) => `
            <div class="item-card" style="padding:14px;">
              <div class="item-head">
                <div>
                  <h3>${escapeHtml(job.title || '')}</h3>
                  <p>${escapeHtml(job.company || '')} · ${escapeHtml(job.location || '')}</p>
                  <div class="tag-row">
                    <span class="tag">${job._score}/100 match</span>
                    ${(job._reasons || []).slice(0, 2).map((reason) => `<span class="tag">${escapeHtml(reason)}</span>`).join('')}
                  </div>
                </div>
                    <div style="display:flex;flex-direction:column;gap:6px;align-items:flex-end;">
                      <button class="btn-secondary btn-small save-job" data-job-index="${job._index}">${isJobSaved(job) ? 'Saved' : 'Save'}</button>
                      <div style="display:flex;flex-direction:column;gap:6px;align-items:flex-end;">
                        <button class="btn-secondary btn-small save-job" data-job-index="${job._index}">${isJobSaved(job) ? 'Saved' : 'Save'}</button>
                        <a class="btn-secondary apply-link" data-job-index="${job._index}" href="${escapeHtml(job.linkedin_search || job.apply_url || `https://www.linkedin.com/jobs/search/?keywords=${encodeURIComponent((job.title || '') + ' ' + (job.company || ''))}`)}" target="_blank" rel="noreferrer">Apply ↗</a>
                      </div>
                    </div>
              </div>
            </div>
          `).join('')}
        </div>
      </div>
      <div class="result-list">
        ${jobs.slice(3).map((job) => `
          <div class="item-card">
            <div class="item-head">
              <div>
                <h3>${escapeHtml(job.title || '')}</h3>
                <p>${escapeHtml(job.company || '')} · ${escapeHtml(job.location || '')} · ${escapeHtml(job.salary || 'Salary not listed')}</p>
                <div class="tag-row">
                  <span class="tag ${escapeHtml(String(job.work_type || '').toLowerCase())}">${escapeHtml(job.work_type || 'On-site')}</span>
                  <span class="tag">${escapeHtml(job.level || 'Mid')}</span>
                  <span class="tag">${job._score}/100 match</span>
                  ${(job.tags || []).slice(0, 3).map((tag) => `<span class="tag">${escapeHtml(tag)}</span>`).join('')}
                </div>
              </div>
              <a class="btn-secondary apply-link" data-job-index="${job._index}" href="${escapeHtml(job.linkedin_search || job.apply_url || `https://www.linkedin.com/jobs/search/?keywords=${encodeURIComponent((job.title || '') + ' ' + (job.company || ''))}`)}" target="_blank" rel="noreferrer">Apply ↗</a>
            </div>
            <p class="subtle" style="margin-top:12px;">${escapeHtml(job.why_good_fit || '')}</p>
            ${(job._reasons || []).length ? `<div class="tag-row">${job._reasons.map((reason) => `<span class="tag">${escapeHtml(reason)}</span>`).join('')}</div>` : ''}
          </div>
        `).join('')}
      </div>
      <div class="item-card">
        <h3>Quick search links</h3>
        <p class="small-copy">Use these to continue the search outside the app.</p>
        <div class="tag-row" style="margin-top:12px;">
          <a class="tag" target="_blank" rel="noreferrer" href="https://www.linkedin.com/jobs/search/?keywords=${encodeURIComponent(role)}">LinkedIn jobs</a>
          <a class="tag" target="_blank" rel="noreferrer" href="https://www.indeed.com/jobs?q=${encodeURIComponent(role)}">Indeed</a>
          <a class="tag" target="_blank" rel="noreferrer" href="https://www.glassdoor.com/Job/jobs.htm?suggestChosen=false&clickSource=searchBtn&typedKeyword=${encodeURIComponent(role)}">Glassdoor</a>
          <a class="tag" target="_blank" rel="noreferrer" href="https://wellfound.com/jobs?role=${encodeURIComponent(role)}">Wellfound</a>
        </div>
      </div>
    </div>
  `;
  $('job-output').classList.remove('empty');
  $('job-output').innerHTML = html;
}

async function generateResearch() {
  const { role, company, location, seniority } = getSharedContext();
  const focus = $('research-focus').value.trim();
  const selected = [...state.selectedTypes].join(', ');

  setStatus($('research-error'), '');
  if (!role) return setStatus($('research-error'), 'Add a target role in the shared context bar first.');
  if (!company) return setStatus($('research-error'), 'Add a company name in the shared context bar first.');

  setLoading('research', true);
  $('research-output').innerHTML = '';
  rememberSearch({ module: 'research', role, company, location, seniority, focus });

  const prompt = `You are an expert career researcher.

Create a concise but useful company research brief for:
Role: ${role}
Company: ${company}
Location: ${location || 'unspecified'}
Seniority: ${seniority}
Research focus: ${focus || 'culture, products, interview style, values, and hiring signals'}
Selected angles: ${selected}

Return ONLY valid JSON with this shape:
{
  "company_brief": {
    "vibe": "short summary of the company atmosphere",
    "interview_style": "how they tend to interview candidates",
    "values": "what they likely care about most",
    "tip": "one practical application tip",
    "summary": "one-sentence summary"
  },
  "key_points": [
    { "title": "Product / market", "text": "..." },
    { "title": "Culture signals", "text": "..." },
    { "title": "Interview clues", "text": "..." }
  ],
  "competitors": ["Company A", "Company B", "Company C"]
}`;

  try {
    const raw = await callGemini(prompt);
    renderResearch(JSON.parse(raw));
  } catch (error) {
    setStatus($('research-error'), error.message);
  } finally {
    setLoading('research', false);
  }
}

async function generateQuestions() {
  const { role, company, seniority } = getSharedContext();
  const count = $('prep-count').value;
  const focus = $('prep-focus').value.trim();
  const types = [...state.selectedTypes];

  setStatus($('prep-error'), '');
  if (!role) return setStatus($('prep-error'), 'Add a target role in the shared context bar first.');
  if (!company) return setStatus($('prep-error'), 'Add a company name in the shared context bar first.');
  if (!types.length) return setStatus($('prep-error'), 'Select at least one question type.');

  setLoading('prep', true);
  $('prep-output').innerHTML = '';
  rememberSearch({ module: 'prep', role, company, seniority, focus });

  const prompt = `You are an expert interview coach.

Generate exactly ${count} interview questions for a ${seniority} ${role} at ${company}.
Question types: ${types.join(', ')}.
${focus ? `Focus area: ${focus}` : ''}

Return ONLY valid JSON:
{
  "company_insights": {
    "interview_style": "brief description",
    "rounds": "typical number of rounds",
    "key_focus": "what they care about",
    "tip": "one powerful tip"
  },
  "questions": [
    {
      "question": "the actual question",
      "type": "behavioral|technical|situational|cultural",
      "difficulty": "easy|medium|hard",
      "why_asked": "what the interviewer is evaluating",
      "hint": "how to approach it",
      "sample_answer_start": "Begin your answer with something like: ..."
    }
  ]
}`;

  try {
    const raw = await callGemini(prompt);
    renderQuestions(JSON.parse(raw));
  } catch (error) {
    setStatus($('prep-error'), error.message);
  } finally {
    setLoading('prep', false);
  }
}

async function tailorResume() {
  const { role, company } = getSharedContext();
  const resume = $('resume-input').value.trim();
  const job = $('job-input').value.trim();
  const mode = $('resume-mode').value;

  setStatus($('resume-error'), '');
  if (!resume) return setStatus($('resume-error'), 'Paste your resume first.');
  if (!job) return setStatus($('resume-error'), 'Paste the job description first.');

  setLoading('resume', true);
  $('resume-output').innerHTML = '';
  const ats = analyzeAts(resume, job);
  state.currentAts = ats;
  rememberAts(ats);

  const instructions = {
    bullets: 'Rewrite ONLY the bullet points to be stronger, ATS-friendly, and aligned with the job description.',
    full: 'Rewrite the full resume to better fit the role while keeping the candidate honest and credible.',
    cover: 'Write a personalized cover letter in 3 concise paragraphs.',
    all: 'Provide tailored bullet points, a full-resume rewrite, a cover letter, and a short ATS keyword list.'
  };

  const prompt = `You are an expert resume writer and ATS optimization specialist.

Target role: ${role || 'unspecified'}
Target company: ${company || 'unspecified'}

Candidate resume:
"""
${resume.slice(0, 3500)}
"""

Job description:
"""
${job.slice(0, 2600)}
"""

Task: ${instructions[mode] || instructions.bullets}

Finish with:
- ATS MATCH SCORE: X/100
- TOP 5 MISSING KEYWORDS: ...
- ONE KEY INSIGHT: ...

Keep the tone professional and specific. Do not make up fake experience.`;

  try {
    const raw = await callGemini(prompt);
    renderResume(raw, ats);
  } catch (error) {
    setStatus($('resume-error'), error.message);
    renderResume('ATS analysis completed locally, but the tailored rewrite could not be generated right now. Try reconnecting your API key and run again.', ats);
  } finally {
    setLoading('resume', false);
  }
}

async function findJobs() {
  const { role, location, seniority } = getSharedContext();
  const skills = $('job-skills').value.trim();
  const workTypes = [...state.selectedWork];
  const level = $('job-level').value;

  setStatus($('job-error'), '');
  if (!role) return setStatus($('job-error'), 'Add a target role in the shared context bar first.');

  setLoading('job', true);
  $('job-output').innerHTML = '';
  rememberSearch({ module: 'jobs', role, location, seniority, skills });

  const prompt = `You are a career advisor.

Find realistic opportunities for a ${seniority} ${role} in ${location || 'any location'}.
Work preference: ${workTypes.join(', ') || 'any'}.
Current level selection: ${level}.
${skills ? `Key skills: ${skills}` : ''}

Return ONLY valid JSON:
{
  "search_insights": {
    "market_summary": "two-sentence overview of the market",
    "avg_salary": "realistic range",
    "top_skill": "single most important skill",
    "timing": "best application strategy right now"
  },
  "jobs": [
    {
      "title": "job title",
      "company": "real company",
      "location": "city or Remote",
      "work_type": "Remote|Hybrid|On-site",
      "level": "Junior|Mid|Senior",
      "salary": "estimated salary range",
      "tags": ["skill1", "skill2", "skill3"],
      "why_good_fit": "one sentence",
      "apply_url": "https://...",
      "linkedin_search": "https://..."
    }
  ]
}`;

  try {
    const raw = await callGemini(prompt);
    renderJobs(JSON.parse(raw), role, { role, location, seniority, skills, workTypes });
  } catch (error) {
    setStatus($('job-error'), error.message);
  } finally {
    setLoading('job', false);
  }
}

function bindCopyButtons() {
  document.querySelectorAll('[data-copy-target]').forEach((button) => {
    button.addEventListener('click', async () => {
      const id = button.dataset.copyTarget;
      const text = $(id).innerText.trim();
      if (!text) return;
      await navigator.clipboard.writeText(text);
      const old = button.textContent;
      button.textContent = 'Copied!';
      setTimeout(() => { button.textContent = old; }, 1200);
    });
  });
}

function bindModal() {
  $('api-status').addEventListener('click', openApiModal);
  $('open-api-modal').addEventListener('click', openApiModal);
  $('save-api-key').addEventListener('click', saveApiKey);
  $('close-api-modal').addEventListener('click', closeApiModal);
  $('api-modal').addEventListener('click', (event) => {
    if (event.target === $('api-modal')) closeApiModal();
  });
}

function bindActions() {
  $('research-btn').addEventListener('click', generateResearch);
  $('prep-btn').addEventListener('click', generateQuestions);
  $('resume-btn').addEventListener('click', tailorResume);
  $('job-btn').addEventListener('click', findJobs);
  $('reset-memory-btn').addEventListener('click', () => {
    if (confirm('Clear your saved CareerIQ memory from this browser?')) {
      resetMemory();
    }
  });
  $('jump-to-start').addEventListener('click', () => {
    document.querySelector('.tab[data-page="research"]').click();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });
}

function bindJobTracking() {
  $('job-output').addEventListener('click', (event) => {
    const link = event.target.closest('.apply-link');
    if (!link) return;
    const jobIndex = Number(link.dataset.jobIndex);
    const job = state.currentJobs[jobIndex];
    if (job) rememberJobClick(job);
  });
}

function syncMemorySummary() {
  const label = $('memory-summary');
  if (!label) return;
  const last = state.memory.recentSearches[0];
  const role = last?.role || state.memory.preferredRoles[0] || 'your target role';
  const company = last?.company || state.memory.preferredCompanies[0] || 'a company';
  const location = last?.location || state.memory.preferredLocations[0] || 'any location';
  label.innerHTML = `
    <strong>${escapeHtml(role)}</strong>
    <p>${escapeHtml(company)} · ${escapeHtml(location)}</p>
  `;
}

function init() {
  updateApiStatus();
  hydrateSharedContextFromMemory();
  updateMemoryBadge();
  syncMemorySummary();
  bindTabs();
  bindActions();
  bindModal();
  bindCopyButtons();
  bindChips('#prep-types', 'type');
  bindChips('#job-work-types', 'work');
  bindJobTracking();
  renderSavedJobs();
  bindSaveActions();
  computeProactiveRecommendations();

  // cloud modal bindings
  const openCloud = $('open-cloud-modal');
  if (openCloud) openCloud.addEventListener('click', openCloudModal);
  const saveCloud = $('save-cloud-btn');
  if (saveCloud) saveCloud.addEventListener('click', saveCloudConfig);
  const closeCloud = $('close-cloud-modal');
  if (closeCloud) closeCloud.addEventListener('click', closeCloudModal);
  const disableCloudBtn = $('disable-cloud');
  if (disableCloudBtn) disableCloudBtn.addEventListener('click', disableCloud);
  // attempt pull from cloud if configured
  pullFromCloud();
}

init();
