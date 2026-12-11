(() => {
  'use strict';

  const Shared = window.LHShared || {};
  const escapeHtml = Shared.escapeHtml || ((s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const safeMediaUrl = Shared.safeMediaUrl || ((v, f = './assets/logo-fallback.svg') => v || f);
  const safeLinkUrl = Shared.safeLinkUrl || ((v, f = '#') => v || f);

  let sessionUser = null;
  let helperReports = [];
  let activeReportId = null;
  let verifUsers = [];
  let verifLoaded = false;
  let faqLoaded = false;
  let siteFaqData = { faq: [], rules: [], globalSettings: {}, server: {} };
  let replyUploader = null;

  function showToast(message, tone = 'success') {
    const el = document.getElementById('helper-toast');
    const msgEl = document.getElementById('helper-toast-msg');
    const dotEl = document.getElementById('helper-toast-dot');
    if (!el || !msgEl) return;
    msgEl.textContent = String(message || '');
    if (dotEl) {
      dotEl.className = 'w-2 h-2 rounded-full ' + (tone === 'error' ? 'bg-rose-400' : 'bg-emerald-400');
    }
    el.classList.remove('hidden');
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => el.classList.add('hidden'), 3200);
  }

  function openLightbox(url, caption = 'Lampiran Foto') {
    const lb = document.getElementById('helper-lightbox');
    const img = document.getElementById('helper-lightbox-img');
    const cap = document.getElementById('helper-lightbox-caption');
    if (!lb || !img) return;
    img.src = safeMediaUrl(url, './assets/logo-fallback.svg');
    if (cap) cap.textContent = caption;
    lb.classList.remove('hidden');
  }
  window.openLightboxMedia = openLightbox;

  document.getElementById('helper-lightbox-close')?.addEventListener('click', () => {
    document.getElementById('helper-lightbox')?.classList.add('hidden');
  });
  document.getElementById('helper-lightbox')?.addEventListener('click', (e) => {
    if (e.target && e.target.id === 'helper-lightbox') {
      document.getElementById('helper-lightbox')?.classList.add('hidden');
    }
  });

  function setDrawerOpen(open) {
    const sidebar = document.getElementById('helper-sidebar');
    const backdrop = document.getElementById('helper-drawer-backdrop');
    if (!sidebar || !backdrop) return;
    sidebar.classList.toggle('-translate-x-full', !open);
    backdrop.classList.toggle('hidden', !open);
  }

  document.getElementById('helper-drawer-open')?.addEventListener('click', () => setDrawerOpen(true));
  document.getElementById('helper-drawer-close')?.addEventListener('click', () => setDrawerOpen(false));
  document.getElementById('helper-drawer-backdrop')?.addEventListener('click', () => setDrawerOpen(false));

  function getStatusMeta(status) {
    const map = {
      OPEN: { label: 'OPEN', cls: 'bg-amber-500/15 text-amber-300 border-amber-400/35' },
      IN_PROGRESS: { label: 'Sedang Dicek', cls: 'bg-sky-500/15 text-sky-300 border-sky-400/35' },
      ESCALATED_TO_DEV: { label: 'Eskalasi Dev', cls: 'bg-purple-500/15 text-purple-300 border-purple-400/35' },
      RESOLVED: { label: 'Selesai', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/35' },
      REJECTED: { label: 'Ditolak', cls: 'bg-rose-500/15 text-rose-300 border-rose-400/35' },
    };
    return map[status] || map.OPEN;
  }

  function switchHelperTab(tabKey) {
    document.querySelectorAll('.helper-tab-panel').forEach((sec) => {
      sec.classList.toggle('hidden', sec.id !== `helper-tab-${tabKey}`);
    });
    document.querySelectorAll('.helper-nav-btn').forEach((btn) => {
      const active = btn.getAttribute('data-helper-tab') === tabKey;
      btn.className = 'helper-nav-btn w-full min-h-[42px] px-3 py-2.5 rounded-xl text-left text-xs font-semibold flex items-center justify-between gap-2 cursor-pointer ' + (
        active
          ? 'bg-emerald-500/15 text-emerald-200 border border-emerald-500/35'
          : 'text-zinc-300 hover:bg-white/[0.05] border border-transparent'
      );
    });
    const titles = {
      bugs: 'Laporan & Bug Tracker',
      verification: 'Verification Panel Warga',
      faq: 'Panduan & FAQ Warga',
    };
    const titleEl = document.getElementById('helper-topbar-title');
    if (titleEl) titleEl.textContent = titles[tabKey] || 'Panel Helper';
    setDrawerOpen(false);

    if (tabKey === 'verification' && !verifLoaded) loadVerificationList();
    if (tabKey === 'faq' && !faqLoaded) loadFaqReference();
  }

  document.querySelectorAll('.helper-nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      switchHelperTab(btn.getAttribute('data-helper-tab') || 'bugs');
    });
  });

  function setHelperGate(mode, msg = '') {
    const gate = document.getElementById('helper-auth-gate');
    const loadEl = document.getElementById('helper-auth-loading');
    const errEl = document.getElementById('helper-auth-error');
    const stEl = document.getElementById('helper-auth-status-text');
    const errMsgEl = document.getElementById('helper-auth-error-msg');
    if (!gate) return;
    if (mode === 'hidden') {
      gate.classList.add('hidden');
      return;
    }
    gate.classList.remove('hidden');
    if (mode === 'error') {
      loadEl?.classList.add('hidden');
      errEl?.classList.remove('hidden');
      if (errMsgEl && msg) errMsgEl.textContent = msg;
    } else {
      errEl?.classList.add('hidden');
      loadEl?.classList.remove('hidden');
      if (stEl) stEl.textContent = msg || 'Memverifikasi akses sesi...';
    }
  }

  document.getElementById('helper-auth-retry-btn')?.addEventListener('click', () => init());

  async function verifySession(attempt = 0) {
    setHelperGate('loading', attempt === 0 ? 'Memverifikasi akses sesi...' : `Server sibuk, mencoba ulang (${attempt + 1}/3)...`);
    try {
      const { res, data, isHtml } = Shared.safeApiFetch
        ? await Shared.safeApiFetch(`/api/auth/me?t=${Date.now()}`, { credentials: 'include', cache: 'no-store' })
        : await fetch(`/api/auth/me?t=${Date.now()}`, { credentials: 'include', cache: 'no-store' }).then(async (r) => ({ res: r, data: await r.json().catch(() => null), isHtml: false }));
      if (res.status === 401 || res.status === 403) {
        window.location.replace('/?unauthorized=1');
        return false;
      }
      if (!res.ok || isHtml || !data) {
        if (attempt < 2) {
          await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
          return verifySession(attempt + 1);
        }
        setHelperGate('error', data?.message || data?.error || `Gagal memverifikasi sesi (HTTP ${res.status}).`);
        return false;
      }
      const allowed = Boolean(data?.authenticated && (data?.isStaff || data?.isAdmin));
      if (!allowed) {
        window.location.replace('/?unauthorized=1');
        return false;
      }
      sessionUser = {
        id: data.user?.id || '',
        username: data.user?.displayName || data.user?.username || 'Helper',
        avatar: data.user?.avatarUrl || './assets/logo-fallback.svg',
        isFounder: Boolean(data.isFounder),
        isAdmin: Boolean(data.canAccessCoreCms ?? data.isAdmin),
        staffRole: data.staffRole || 'Staff & Helper',
      };

      const nameEl = document.getElementById('helper-name');
      const roleEl = document.getElementById('helper-role-badge');
      const avatarEl = document.getElementById('helper-avatar');
      const adminLink = document.getElementById('helper-switch-admin-link');
      if (nameEl) nameEl.textContent = sessionUser.username;
      if (roleEl) roleEl.textContent = sessionUser.isFounder ? '👑 FOUNDER / OWNER' : sessionUser.staffRole;
      if (avatarEl) avatarEl.src = safeMediaUrl(sessionUser.avatar);
      if (adminLink && sessionUser.isAdmin) adminLink.classList.remove('hidden');
      if (sessionUser.isFounder) {
        document.getElementById('helper-profile-card')?.classList.add('founder-card-surface');
      }
      setHelperGate('hidden');
      return true;
    } catch (err) {
      if (attempt < 2) {
        await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
        return verifySession(attempt + 1);
      }
      setHelperGate('error', err?.message || 'Koneksi terganggu saat memverifikasi sesi Panel Helper.');
      return false;
    }
  }

  async function loadBugReports() {
    try {
      const { res, data } = Shared.safeApiFetch
        ? await Shared.safeApiFetch(`/api/bug-reports?scope=all&t=${Date.now()}`, { credentials: 'include', cache: 'no-store' })
        : await fetch(`/api/bug-reports?scope=all&t=${Date.now()}`, { credentials: 'include', cache: 'no-store' }).then(async (r) => ({ res: r, data: await r.json().catch(() => ({})) }));
      if (!res.ok) throw new Error(data?.message || 'Gagal memuat laporan bug');
      helperReports = Array.isArray(data?.reports) ? data.reports : [];
      const sum = data?.summary || {};
      const activeTotal = (Number(sum.open) || 0) + (Number(sum.inProgress) || 0) + (Number(sum.escalated) || 0);

      if (document.getElementById('helper-bug-active-badge')) document.getElementById('helper-bug-active-badge').textContent = String(activeTotal);
      if (document.getElementById('helper-kpi-active')) document.getElementById('helper-kpi-active').textContent = String(activeTotal);
      if (document.getElementById('helper-kpi-open')) document.getElementById('helper-kpi-open').textContent = String(sum.open || 0);
      if (document.getElementById('helper-kpi-progress')) document.getElementById('helper-kpi-progress').textContent = String(sum.inProgress || 0);
      if (document.getElementById('helper-kpi-escalated')) document.getElementById('helper-kpi-escalated').textContent = String(sum.escalated || 0);

      renderBugList();
      if (activeReportId) {
        const current = helperReports.find((r) => Number(r.id) === Number(activeReportId));
        if (current) selectBugReport(current.id);
      } else if (helperReports.length > 0) {
        selectBugReport(helperReports[0].id);
      }
    } catch (err) {
      const listEl = document.getElementById('helper-bug-list');
      if (listEl) listEl.innerHTML = `<div class="helper-card rounded-2xl p-6 text-center text-xs text-rose-300">${escapeHtml(err?.message || 'Gagal memuat laporan')}</div>`;
    }
  }

  function renderBugList() {
    const listEl = document.getElementById('helper-bug-list');
    if (!listEl) return;
    const q = (document.getElementById('helper-bug-search')?.value || '').trim().toLowerCase();
    const stFilter = document.getElementById('helper-bug-status-filter')?.value || 'ALL';
    const catFilter = document.getElementById('helper-bug-cat-filter')?.value || 'ALL';

    const filtered = helperReports.filter((r) => {
      if (stFilter !== 'ALL' && r.status !== stFilter) return false;
      if (catFilter !== 'ALL' && r.category !== catFilter) return false;
      if (q) {
        const hay = `${r.ticket_code} ${r.title} ${r.user_discord_name} ${r.character_name} ${r.ucp_name} ${r.handled_by_name}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (filtered.length === 0) {
      listEl.innerHTML = '<div class="helper-card rounded-2xl p-6 text-center text-xs text-zinc-400">Tidak ada tiket sesuai filter.</div>';
      return;
    }

    listEl.innerHTML = filtered.map((r) => {
      const st = getStatusMeta(r.status);
      const selected = Number(activeReportId) === Number(r.id);
      const handlerLine = r.handled_by_name
        ? `<span class="text-[10px] font-semibold ${r.handled_by_is_founder ? 'text-amber-300' : 'text-emerald-300'}">${r.handled_by_is_founder ? '👑 ' : ''}Ditangani: ${escapeHtml(r.handled_by_name)}</span>`
        : '<span class="text-[10px] text-zinc-500">Belum diambil</span>';
      return `
        <button type="button" data-h-bug-id="${r.id}" class="h-bug-item w-full text-left helper-card rounded-2xl p-3.5 space-y-1.5 transition-colors cursor-pointer ${selected ? 'border-emerald-400/65 bg-emerald-500/10' : 'hover:border-white/25'}">
          <div class="flex flex-wrap items-center justify-between gap-1.5">
            <span class="font-mono text-[11px] font-bold text-emerald-300">${escapeHtml(r.ticket_code)}</span>
            <span class="px-2 py-0.5 rounded-full border text-[10px] font-bold uppercase ${st.cls}">${escapeHtml(st.label)}</span>
          </div>
          <div class="text-xs sm:text-sm font-bold text-white line-clamp-1">${escapeHtml(r.title)}</div>
          <div class="flex items-center justify-between gap-2 text-[11px] text-zinc-400">
            <span class="truncate">@${escapeHtml(r.user_discord_name || '-')} • ${escapeHtml(r.category)}</span>
            <span class="shrink-0 font-mono">${r.reply_count || 0} balasan</span>
          </div>
          <div class="pt-0.5">${handlerLine}</div>
        </button>`;
    }).join('');

    listEl.querySelectorAll('.h-bug-item').forEach((btn) => {
      btn.addEventListener('click', () => selectBugReport(Number(btn.getAttribute('data-h-bug-id'))));
    });
  }

  function selectBugReport(reportId) {
    const r = helperReports.find((x) => Number(x.id) === Number(reportId));
    if (!r) return;
    activeReportId = r.id;
    renderBugList();

    document.getElementById('helper-bug-empty')?.classList.add('hidden');
    document.getElementById('helper-bug-detail')?.classList.remove('hidden');

    document.getElementById('h-detail-code').textContent = r.ticket_code;
    document.getElementById('h-detail-priority').textContent = r.priority;
    document.getElementById('h-detail-category').textContent = r.category;
    document.getElementById('h-detail-title').textContent = r.title;
    document.getElementById('h-detail-reporter').textContent = `Pelapor: @${r.user_discord_name || '-'} | UCP: ${r.ucp_name || '-'} | IC: ${r.character_name || '-'}`;
    document.getElementById('h-detail-desc').textContent = r.description;
    document.getElementById('h-detail-status-select').value = r.status || 'OPEN';

    const handlerWrap = document.getElementById('h-detail-handler-wrap');
    if (handlerWrap) {
      const badge = Shared.renderHandlerBadgeHtml ? Shared.renderHandlerBadgeHtml(r) : escapeHtml(r.handled_by_name || 'Menunggu');
      handlerWrap.innerHTML = `<span class="text-[11px] font-semibold text-zinc-400">Ditangani oleh:</span> ${badge}`;
    }

    const claimBtn = document.getElementById('h-detail-claim-btn');
    if (claimBtn) {
      const claimedByMe = Boolean(r.handled_by_discord_id && sessionUser?.id && String(r.handled_by_discord_id) === String(sessionUser.id));
      claimBtn.disabled = claimedByMe;
      if (claimedByMe) {
        claimBtn.textContent = '✓ Anda Sedang Menangani';
        claimBtn.className = 'min-h-[38px] px-3.5 py-2 rounded-xl bg-emerald-500/15 border border-emerald-400/40 text-xs font-bold text-emerald-300 opacity-85 cursor-default';
      } else if (r.handled_by_name) {
        claimBtn.textContent = 'Ambil Alih Kasus Ini';
        claimBtn.className = 'min-h-[38px] px-3.5 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/45 text-xs font-bold text-amber-200 transition-colors cursor-pointer';
      } else {
        claimBtn.textContent = 'Ambil / Tangani Kasus Ini';
        claimBtn.className = 'min-h-[38px] px-3.5 py-2 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/50 text-xs font-bold text-amber-200 transition-colors cursor-pointer';
      }
    }

    const evWrap = document.getElementById('h-detail-evidence-wrap');
    const evImgBtn = document.getElementById('h-detail-evidence-img-btn');
    const evThumb = document.getElementById('h-detail-evidence-thumb');
    const evLink = document.getElementById('h-detail-evidence-link');
    if (r.evidence_url && evWrap) {
      evWrap.classList.remove('hidden');
      const isImg = Shared.isImageUrl ? Shared.isImageUrl(r.evidence_url) : false;
      if (isImg && evImgBtn && evThumb) {
        evThumb.src = safeMediaUrl(r.evidence_url);
        evImgBtn.classList.remove('hidden');
        evImgBtn.onclick = () => openLightbox(r.evidence_url, `Bukti ${r.ticket_code}`);
      } else if (evImgBtn) {
        evImgBtn.classList.add('hidden');
      }
      if (evLink) evLink.href = safeLinkUrl(r.evidence_url, '#');
    } else if (evWrap) {
      evWrap.classList.add('hidden');
    }

    const repliesEl = document.getElementById('helper-bug-replies');
    if (repliesEl) {
      const replies = Array.isArray(r.replies) ? r.replies : [];
      repliesEl.innerHTML = replies.length
        ? replies.map((rep) => {
            const isFounderRep = Boolean(rep.is_founder);
            const cls = isFounderRep
              ? 'founder-card-surface border border-amber-400/50'
              : rep.is_staff
                ? 'bg-emerald-950/35 border border-emerald-500/30'
                : 'bg-black/35 border border-white/10';
            const roleBadge = isFounderRep
              ? '<span class="founder-badge-pill inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-extrabold uppercase tracking-wider">👑 FOUNDER / OWNER</span>'
              : rep.is_staff
                ? `<span class="px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/35 text-[9px] font-bold uppercase text-emerald-200">${escapeHtml(rep.sender_role || 'Staff')}</span>`
                : '<span class="px-2 py-0.5 rounded-full bg-white/5 border border-white/10 text-[9px] font-semibold uppercase text-zinc-400">Warga</span>';
            const crown = isFounderRep && Shared.renderFounderCrownSvg ? Shared.renderFounderCrownSvg('w-3.5 h-3.5') : '';
            const attachHtml = rep.attachment_url
              ? `<div class="mt-2"><button type="button" data-lb-url="${escapeHtml(rep.attachment_url)}" class="h-reply-lb inline-block rounded-lg overflow-hidden border border-white/15 bg-black/40 cursor-zoom-in"><img src="${escapeHtml(safeMediaUrl(rep.attachment_url))}" alt="Lampiran Balasan" class="h-20 w-auto object-cover" /></button></div>`
              : '';
            return `
              <div class="rounded-xl p-3 text-xs ${cls}">
                <div class="flex flex-wrap items-center justify-between gap-2 mb-1">
                  <div class="flex items-center gap-1.5 min-w-0">
                    ${crown}
                    <span class="font-bold truncate ${isFounderRep ? 'founder-text-gold' : 'text-white'}">${escapeHtml(rep.sender_name || 'User')}</span>
                    ${roleBadge}
                  </div>
                  <span class="text-[10px] font-mono text-zinc-500">${escapeHtml((rep.created_at || '').slice(0, 16).replace('T', ' '))}</span>
                </div>
                <p class="text-zinc-200 whitespace-pre-line leading-relaxed">${escapeHtml(rep.message)}</p>
                ${attachHtml}
              </div>`;
          }).join('')
        : '<div class="text-xs text-zinc-500 italic">Belum ada balasan pada tiket ini.</div>';

      repliesEl.querySelectorAll('.h-reply-lb').forEach((btn) => {
        btn.addEventListener('click', () => openLightbox(btn.getAttribute('data-lb-url'), `Lampiran Tiket ${r.ticket_code}`));
      });
    }
  }

  async function mutateBugStatus(payloadBody, successMsg) {
    if (!activeReportId) return;
    try {
      const { res, data: json } = Shared.safeApiFetch
        ? await Shared.safeApiFetch('/api/bug-reports', {
            method: 'PUT',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: activeReportId, ...payloadBody }),
          })
        : await fetch('/api/bug-reports', {
            method: 'PUT',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: activeReportId, ...payloadBody }),
          }).then(async (r) => ({ res: r, data: await r.json().catch(() => ({})) }));
      if (!res.ok || !json?.success) throw new Error(json?.message || json?.error || 'Gagal memperbarui tiket.');
      showToast(successMsg || json.message || 'Tiket diperbarui.');
      await loadBugReports();
    } catch (err) {
      showToast(err?.message || 'Gagal memperbarui tiket.', 'error');
    }
  }

  document.getElementById('h-detail-claim-btn')?.addEventListener('click', () => {
    mutateBugStatus({ action: 'claim' }, 'Anda sekarang menangani kasus ini.');
  });
  document.getElementById('h-detail-status-save')?.addEventListener('click', () => {
    const nextSt = document.getElementById('h-detail-status-select')?.value || 'OPEN';
    mutateBugStatus({ status: nextSt }, `Status diperbarui: ${nextSt}`);
  });
  document.querySelectorAll('.h-quick-status-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const st = btn.getAttribute('data-h-quick-status') || 'IN_PROGRESS';
      mutateBugStatus({ status: st }, `Status diperbarui: ${st}`);
    });
  });

  document.getElementById('helper-bug-refresh')?.addEventListener('click', loadBugReports);
  document.getElementById('helper-bug-search')?.addEventListener('input', renderBugList);
  document.getElementById('helper-bug-status-filter')?.addEventListener('change', renderBugList);
  document.getElementById('helper-bug-cat-filter')?.addEventListener('change', renderBugList);

  document.getElementById('helper-bug-reply-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!activeReportId) return;
    const inp = document.getElementById('helper-bug-reply-input');
    const attInp = document.getElementById('helper-bug-reply-attachment');
    const btn = document.getElementById('helper-bug-reply-submit');
    const msg = inp?.value.trim() || '';
    const att = attInp?.value.trim() || '';
    if (msg.length < 2) return;
    if (btn) btn.disabled = true;
    try {
      const { res, data: json } = Shared.safeApiFetch
        ? await Shared.safeApiFetch('/api/bug-reports', {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'reply', report_id: activeReportId, message: msg, attachment_url: att }),
          })
        : await fetch('/api/bug-reports', {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'reply', report_id: activeReportId, message: msg, attachment_url: att }),
          }).then(async (r) => ({ res: r, data: await r.json().catch(() => ({})) }));
      if (!res.ok || !json?.success) throw new Error(json?.message || json?.error || 'Gagal mengirim balasan.');
      if (inp) inp.value = '';
      if (replyUploader) replyUploader.clear();
      showToast('Balasan berhasil dikirim.');
      await loadBugReports();
    } catch (err) {
      showToast(err?.message || 'Gagal mengirim balasan.', 'error');
    } finally {
      if (btn) btn.disabled = false;
    }
  });

  // TAB 2: VERIFICATION PANEL
  async function loadVerificationList() {
    verifLoaded = true;
    try {
      const res = await fetch(`/api/admin/verification?t=${Date.now()}`, { credentials: 'include', cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.message || 'Gagal memuat daftar verifikasi.');
      verifUsers = Array.isArray(data?.users) ? data.users : Array.isArray(data) ? data : [];
      renderVerificationList();
    } catch (err) {
      const el = document.getElementById('helper-verif-list');
      if (el) el.innerHTML = `<div class="helper-card rounded-2xl p-6 text-center text-xs text-rose-300 md:col-span-2">${escapeHtml(err?.message || 'Gagal memuat verifikasi.')}</div>`;
    }
  }

  function renderVerificationList() {
    const el = document.getElementById('helper-verif-list');
    if (!el) return;
    const q = (document.getElementById('helper-verif-search')?.value || '').trim().toLowerCase();
    const filtered = verifUsers.filter((u) => {
      if (!q) return true;
      const hay = `${u.username || ''} ${u.global_name || ''} ${u.discord_id || u.id || ''} ${u.ucp_name || ''} ${u.ic_name || ''}`.toLowerCase();
      return hay.includes(q);
    });
    if (filtered.length === 0) {
      el.innerHTML = '<div class="helper-card rounded-2xl p-6 text-center text-xs text-zinc-400 md:col-span-2">Belum ada data warga yang cocok.</div>';
      return;
    }
    el.innerHTML = filtered.slice(0, 60).map((u) => {
      const verified = Boolean(u.is_verified || u.verified);
      return `
        <div class="helper-card rounded-2xl p-4 flex items-center gap-3">
          <img src="${escapeHtml(safeMediaUrl(u.avatar_url || u.custom_avatar_url))}" onerror="this.onerror=null;this.src='./assets/logo-fallback.svg';" alt="${escapeHtml(u.username || 'Warga')}" class="w-11 h-11 rounded-full object-cover border border-white/15 shrink-0" />
          <div class="min-w-0 flex-1 space-y-0.5">
            <div class="flex items-center justify-between gap-2">
              <span class="text-xs sm:text-sm font-bold text-white truncate">${escapeHtml(u.global_name || u.username || 'Warga')}</span>
              <span class="px-2 py-0.5 rounded-full text-[10px] font-bold border ${verified ? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/35' : 'bg-zinc-800 text-zinc-400 border-white/10'}">${verified ? 'Terverifikasi' : 'Belum Verif'}</span>
            </div>
            <div class="text-[11px] font-mono text-zinc-400 truncate">UCP: ${escapeHtml(u.ucp_name || '-')} • IC: ${escapeHtml(u.ic_name || '-')}</div>
            <div class="text-[10px] font-mono text-zinc-500 truncate">ID: ${escapeHtml(u.discord_id || u.id || '-')}</div>
          </div>
        </div>`;
    }).join('');
  }

  document.getElementById('helper-verif-refresh')?.addEventListener('click', loadVerificationList);
  document.getElementById('helper-verif-search')?.addEventListener('input', renderVerificationList);

  // TAB 3: PANDUAN & FAQ WARGA
  async function loadFaqReference() {
    faqLoaded = true;
    try {
      const res = await fetch(`/api/site-data?t=${Date.now()}`, { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      siteFaqData = {
        faq: Array.isArray(data?.faq) ? data.faq : [],
        rules: Array.isArray(data?.rules) ? data.rules : [],
        globalSettings: data?.globalSettings || {},
        server: data?.server || {},
      };
      renderFaqReference();
    } catch {
      const el = document.getElementById('helper-faq-list');
      if (el) el.innerHTML = '<div class="helper-card rounded-2xl p-6 text-center text-xs text-rose-300 md:col-span-2">Gagal memuat data FAQ & Panduan.</div>';
    }
  }

  function renderFaqReference() {
    const el = document.getElementById('helper-faq-list');
    if (!el) return;
    const q = (document.getElementById('helper-faq-search')?.value || '').trim().toLowerCase();
    const cards = [
      ...siteFaqData.faq.map((f) => ({ kind: 'FAQ', title: f.question || f.q || '-', body: f.answer || f.a || '-' })),
      ...siteFaqData.rules.map((r) => ({ kind: 'Peraturan', title: r.title || r.category || '-', body: r.description || r.summary || (Array.isArray(r.items) ? r.items.join(' • ') : '-') })),
    ].filter((item) => {
      if (!q) return true;
      return `${item.kind} ${item.title} ${item.body}`.toLowerCase().includes(q);
    });

    if (cards.length === 0) {
      el.innerHTML = '<div class="helper-card rounded-2xl p-6 text-center text-xs text-zinc-400 md:col-span-2">Belum ada panduan yang sesuai pencarian.</div>';
      return;
    }

    el.innerHTML = cards.map((item, idx) => `
      <div class="helper-card rounded-2xl p-4 flex flex-col justify-between gap-3">
        <div class="space-y-1.5">
          <span class="inline-block px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-white/[0.06] text-emerald-300 border border-emerald-500/25">${escapeHtml(item.kind)}</span>
          <h3 class="text-sm font-bold text-white">${escapeHtml(item.title)}</h3>
          <p class="text-xs text-zinc-300 whitespace-pre-line leading-relaxed">${escapeHtml(item.body)}</p>
        </div>
        <button type="button" data-copy-faq="${idx}" class="h-faq-copy-btn self-start min-h-[34px] px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-[11px] font-semibold text-zinc-200 cursor-pointer">
          Salin Jawaban
        </button>
      </div>
    `).join('');

    el.querySelectorAll('.h-faq-copy-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const idx = Number(btn.getAttribute('data-copy-faq'));
        const item = cards[idx];
        if (!item) return;
        try {
          await navigator.clipboard.writeText(`**${item.title}**\n${item.body}`);
          showToast('Jawaban resmi berhasil disalin!');
        } catch {
          showToast('Gagal menyalin ke clipboard.', 'error');
        }
      });
    });
  }

  document.getElementById('helper-faq-search')?.addEventListener('input', renderFaqReference);
  document.getElementById('helper-faq-copy-ip')?.addEventListener('click', async () => {
    const cfg = Shared.DEFAULT_GLOBAL_CONFIG || {};
    const ip = siteFaqData.globalSettings?.serverIp || `${siteFaqData.server?.ip || cfg.serverHost || '82.25.36.26'}:${siteFaqData.server?.port || cfg.serverPort || 7035}`;
    const dc = siteFaqData.globalSettings?.discordInviteUrl || cfg.discordInviteUrl || 'https://discord.gg/XkyGGmVaH3';
    try {
      await navigator.clipboard.writeText(`IP Server LogHorizon City: ${ip}\nDiscord Resmi: ${dc}\nPortal Web: https://logcity.web.id`);
      showToast('Info koneksi & Discord disalin!');
    } catch {
      showToast('Gagal menyalin info koneksi.', 'error');
    }
  });

  async function init() {
    const ok = await verifySession();
    if (!ok) return;
    if (Shared.mountImageUploader) {
      replyUploader = Shared.mountImageUploader(document.getElementById('helper-bug-reply-uploader'), {
        inputEl: '#helper-bug-reply-attachment',
        pasteTarget: '#helper-bug-reply-form',
        allowPaste: true,
        compact: true,
        label: 'Lampirkan Screenshot',
        hint: 'Opsional: Drag & drop, pilih foto, atau Ctrl+V di kotak balasan',
      });
    }
    await loadBugReports();
  }

  init();
})();
