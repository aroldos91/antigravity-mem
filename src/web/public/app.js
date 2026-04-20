// ─── Antigravity Mem: Frontend App ───

const API = '';
let currentView = 'stream';
let currentFilter = '';
let allStats = null;

// ─── Initialization ───

document.addEventListener('DOMContentLoaded', async () => {
  await loadStats();
  await loadStream();
});

// ─── API Helpers ───

async function api(endpoint) {
  try {
    const res = await fetch(`${API}${endpoint}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } catch (err) {
    console.error(`API error: ${endpoint}`, err);
    return null;
  }
}

// ─── Stats ───

async function loadStats() {
  const stats = await api('/api/stats');
  if (!stats) return;
  allStats = stats;

  document.getElementById('statObservations').textContent = stats.total_observations.toLocaleString();
  document.getElementById('statSessions').textContent = stats.total_sessions.toLocaleString();
  document.getElementById('statProjects').textContent = stats.total_projects.toLocaleString();

  const sizeKB = stats.database_size_bytes / 1024;
  document.getElementById('statSize').textContent =
    sizeKB > 1024 ? `${(sizeKB / 1024).toFixed(1)} MB` : `${sizeKB.toFixed(0)} KB`;
}

// ─── Views ───

function switchView(view) {
  currentView = view;

  // Update nav buttons
  document.querySelectorAll('.nav-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.view === view);
  });

  // Load appropriate content
  switch (view) {
    case 'stream': loadStream(); break;
    case 'search': performSearch(); break;
    case 'sessions': loadSessions(); break;
  }
}

// ─── Stream View ───

async function loadStream() {
  showLoading();
  const data = await api('/api/timeline?window=30');
  if (!data || !data.entries) {
    showEmpty('No observations yet', 'Run `antigravity-mem scan` to import your Antigravity conversations.');
    return;
  }

  renderObservations(data.entries);
}

// ─── Search ───

async function performSearch() {
  const query = document.getElementById('searchInput').value.trim();
  if (!query && currentView === 'search') {
    showEmpty('Search your memory', 'Type a query and press Enter to search across all your observations.');
    return;
  }
  if (!query) return;

  showLoading();

  let endpoint = `/api/search?q=${encodeURIComponent(query)}`;
  if (currentFilter) endpoint += `&type=${currentFilter}`;

  const data = await api(endpoint);
  if (!data || !data.results || data.results.length === 0) {
    showEmpty('No results', `No observations found for "${query}". Try different keywords.`);
    return;
  }

  // Fetch full details for search results
  const ids = data.results.map(r => r.id).join(',');
  const details = await api(`/api/observations/${ids}`);

  if (details && details.observations) {
    renderObservations(details.observations);
  } else {
    renderSearchResults(data.results);
  }
}

function toggleFilter(btn, type) {
  currentFilter = type;
  document.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');

  if (document.getElementById('searchInput').value.trim()) {
    performSearch();
  }
}

function renderSearchResults(results) {
  const content = document.getElementById('contentArea');
  content.innerHTML = `
    <div class="section-title">
      🔍 Search Results <span class="count">${results.length}</span>
    </div>
    <div class="observations-grid">
      ${results.map(r => `
        <div class="obs-card" onclick="showDetail(${r.id})">
          <div class="obs-card-header">
            <span class="obs-type-badge ${r.type}">${typeIcon(r.type)} ${r.type}</span>
            <span class="obs-id">#${r.id}</span>
          </div>
          <div class="obs-title">${escapeHtml(r.title)}</div>
          <div class="obs-summary">${escapeHtml(r.summary).slice(0, 200)}</div>
          <div class="obs-meta">
            <span class="obs-meta-item">📁 ${r.project || 'No project'}</span>
            <span class="obs-meta-item">📊 Score: ${r.score.toFixed(2)}</span>
          </div>
        </div>
      `).join('')}
    </div>
  `;
}

// ─── Sessions View ───

async function loadSessions() {
  showLoading();
  const data = await api('/api/sessions');
  if (!data || !data.sessions || data.sessions.length === 0) {
    showEmpty('No sessions', 'No conversation sessions found. Run a scan first.');
    return;
  }

  const content = document.getElementById('contentArea');
  content.innerHTML = `
    <div class="section-title">
      💬 Sessions <span class="count">${data.sessions.length}</span>
    </div>
    <div class="sessions-list">
      ${data.sessions.map(s => `
        <div class="session-card" onclick="loadSessionObservations('${s.conversation_id}')">
          <div class="session-title">${escapeHtml(s.title)}</div>
          <div class="session-summary">${escapeHtml(s.summary).slice(0, 250)}</div>
          <div class="session-meta">
            <span>📁 ${s.project || 'No project'}</span>
            <span>📝 ${s.observation_count} observations</span>
            <span>📅 ${formatDate(s.ended_at)}</span>
          </div>
        </div>
      `).join('')}
    </div>
  `;
}

async function loadSessionObservations(conversationId) {
  showLoading();
  const data = await api(`/api/search?q=${encodeURIComponent(conversationId)}`);
  if (data && data.results) {
    const ids = data.results.map(r => r.id).join(',');
    const details = await api(`/api/observations/${ids}`);
    if (details && details.observations) {
      renderObservations(details.observations);
      return;
    }
  }

  showEmpty('No observations', 'No observations found for this session.');
}

// ─── Observation Rendering ───

function renderObservations(observations) {
  const content = document.getElementById('contentArea');
  const title = currentView === 'stream' ? '⚡ Recent Activity' :
                currentView === 'search' ? '🔍 Search Results' : '📝 Observations';

  content.innerHTML = `
    <div class="section-title">
      ${title} <span class="count">${observations.length}</span>
    </div>
    <div class="observations-grid">
      ${observations.map(obs => renderObsCard(obs)).join('')}
    </div>
  `;
}

function renderObsCard(obs) {
  const tags = Array.isArray(obs.tags) ? obs.tags : safeParse(obs.tags, []);
  const files = Array.isArray(obs.files_touched) ? obs.files_touched : safeParse(obs.files_touched, []);

  return `
    <div class="obs-card" onclick="showDetail(${obs.id})">
      <div class="obs-card-header">
        <span class="obs-type-badge ${obs.type}">${typeIcon(obs.type)} ${obs.type}</span>
        <span class="obs-id">#${obs.id} · ${formatDate(obs.timestamp)}</span>
      </div>
      <div class="obs-title">${escapeHtml(obs.title)}</div>
      <div class="obs-summary">${escapeHtml(obs.summary).slice(0, 250)}</div>
      <div class="obs-meta">
        ${obs.project ? `<span class="obs-meta-item">📁 ${obs.project}</span>` : ''}
        ${files.length > 0 ? `<span class="obs-meta-item">📄 ${files.length} files</span>` : ''}
      </div>
      ${tags.length > 0 ? `
        <div class="obs-tags">
          ${tags.slice(0, 6).map(t => `<span class="obs-tag">${escapeHtml(t)}</span>`).join('')}
        </div>
      ` : ''}
    </div>
  `;
}

// ─── Detail Modal ───

async function showDetail(id) {
  const data = await api(`/api/observations/${id}`);
  if (!data || !data.observations || data.observations.length === 0) return;

  const obs = data.observations[0];
  const tags = Array.isArray(obs.tags) ? obs.tags : safeParse(obs.tags, []);
  const files = Array.isArray(obs.files_touched) ? obs.files_touched : safeParse(obs.files_touched, []);

  const modal = document.getElementById('detailModal');
  const body = document.getElementById('modalBody');

  body.innerHTML = `
    <div class="modal-body" style="position:relative">
      <button class="modal-close" onclick="closeModal()">✕</button>
      <div style="display:flex; align-items:center; gap:12px; margin-bottom:20px">
        <span class="obs-type-badge ${obs.type}" style="font-size:0.85rem">${typeIcon(obs.type)} ${obs.type}</span>
        <span class="obs-id">#${obs.id}</span>
      </div>
      <h3>${escapeHtml(obs.title)}</h3>
      <div style="color:var(--text-secondary); margin-bottom:16px; line-height:1.6">
        ${escapeHtml(obs.summary)}
      </div>
      <div style="display:flex;gap:16px;margin-bottom:20px;color:var(--text-muted);font-size:0.85rem">
        <span>📅 ${formatDate(obs.timestamp)}</span>
        ${obs.project ? `<span>📁 ${obs.project}</span>` : ''}
        <span>💬 ${obs.conversation_id.slice(0, 8)}...</span>
      </div>
      ${tags.length > 0 ? `
        <div class="obs-tags" style="margin-bottom:20px">
          ${tags.map(t => `<span class="obs-tag">${escapeHtml(t)}</span>`).join('')}
        </div>
      ` : ''}
      <h4 style="color:var(--text-primary);margin-bottom:12px;font-size:0.95rem">Content</h4>
      <pre>${escapeHtml(obs.content)}</pre>
      ${files.length > 0 ? `
        <h4 style="color:var(--text-primary);margin:20px 0 12px;font-size:0.95rem">Files Touched</h4>
        <ul class="modal-files">
          ${files.map(f => `<li>${escapeHtml(f)}</li>`).join('')}
        </ul>
      ` : ''}
    </div>
  `;

  modal.style.display = 'flex';
  document.body.style.overflow = 'hidden';
}

function closeModal() {
  document.getElementById('detailModal').style.display = 'none';
  document.body.style.overflow = '';
}

// Close modal on Escape
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeModal();
});

// ─── Helpers ───

function showLoading() {
  document.getElementById('contentArea').innerHTML = `
    <div class="loading"><div class="spinner"></div></div>
  `;
}

function showEmpty(title, message) {
  document.getElementById('contentArea').innerHTML = `
    <div class="empty-state">
      <div class="empty-state-icon">🧠</div>
      <h3>${escapeHtml(title)}</h3>
      <p>${escapeHtml(message)}</p>
    </div>
  `;
}

function typeIcon(type) {
  const icons = {
    walkthrough: '📝',
    task: '✅',
    plan: '📋',
    analysis: '🔬',
    code_change: '💻',
    bug_fix: '🐛',
    decision: '🎯',
    research: '🔍',
    configuration: '⚙️',
  };
  return icons[type] || '📄';
}

function formatDate(dateStr) {
  if (!dateStr) return '';
  try {
    const d = new Date(dateStr);
    const now = new Date();
    const diff = now - d;
    const hours = diff / (1000 * 60 * 60);

    if (hours < 1) return 'Just now';
    if (hours < 24) return `${Math.floor(hours)}h ago`;
    if (hours < 48) return 'Yesterday';
    if (hours < 168) return `${Math.floor(hours / 24)}d ago`;

    return d.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: d.getFullYear() !== now.getFullYear() ? 'numeric' : undefined,
    });
  } catch {
    return dateStr;
  }
}

function escapeHtml(str) {
  if (!str) return '';
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

function safeParse(str, fallback) {
  if (Array.isArray(str)) return str;
  try {
    return JSON.parse(str);
  } catch {
    return fallback;
  }
}
