(() => {
  'use strict';

  const Shared = window.LHShared || {};
  const escapeHtml = Shared.escapeHtml || ((s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const safeMediaUrl = Shared.safeMediaUrl || ((u, fb = './assets/vehicle-placeholder.svg') => u || fb);
  const showToast = (msg, err = false) => Shared.showToast?.(msg, err);

  const $ = (id) => document.getElementById(id);

  let allArticles = [];
  let activeCategory = 'Semua';
  let searchQuery = '';
  let currentArticle = null;

  function formatWib(isoStr) {
    const ms = Date.parse(String(isoStr || ''));
    if (!Number.isFinite(ms)) return '-';
    try {
      return new Intl.DateTimeFormat('id-ID', {
        timeZone: 'Asia/Jakarta',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date(ms)) + ' WIB';
    } catch {
      return String(isoStr);
    }
  }

  function setEditionDate() {
    const el = $('news-edition-date');
    const yr = $('news-footer-year');
    if (yr) yr.textContent = String(new Date().getFullYear());
    if (!el) return;
    try {
      el.textContent = new Intl.DateTimeFormat('id-ID', {
        timeZone: 'Asia/Jakarta',
        weekday: 'long',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      }).format(new Date());
    } catch {}
  }

  async function syncAuthSession() {
    try {
      const res = await fetch(`/api/me?t=${Date.now()}`, { credentials: 'include', cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      if (!data?.authenticated) return;
      const loginBtn = $('news-nav-login-btn');
      const userPill = $('news-nav-user-pill');
      const navPanelSlot = $('news-nav-panel-slot');
      const drawerPanelSlot = $('news-drawer-panel-slot');
      const drawerLoginBtn = $('news-drawer-login-btn');
      if (loginBtn) loginBtn.classList.add('hidden');
      if (drawerLoginBtn) drawerLoginBtn.classList.add('hidden');
      if (userPill) {
        userPill.classList.remove('hidden');
        userPill.classList.add('inline-flex');
      }
      if ($('news-nav-username')) $('news-nav-username').textContent = data.user?.displayName || data.user?.username || 'Warga';
      if ($('news-nav-avatar')) $('news-nav-avatar').src = safeMediaUrl(data.user?.avatarUrl, './assets/logo-fallback.svg');
      const rolePill = $('news-nav-role-badge');
      if (rolePill) {
        if (data.isOwner) {
          rolePill.textContent = 'OWNER';
          rolePill.className = 'hidden sm:inline-block px-1.5 py-0.5 rounded bg-violet-500/20 border border-violet-400/40 text-[9px] font-extrabold uppercase text-violet-300';
        } else if (data.isAdmin) {
          rolePill.textContent = 'ADMIN';
          rolePill.className = 'hidden sm:inline-block px-1.5 py-0.5 rounded bg-purple-500/20 border border-purple-400/40 text-[9px] font-extrabold uppercase text-purple-200';
        } else if (data.isStaff) {
          rolePill.textContent = 'STAFF';
          rolePill.className = 'hidden sm:inline-block px-1.5 py-0.5 rounded bg-emerald-500/20 border border-emerald-400/40 text-[9px] font-extrabold uppercase text-emerald-200';
        } else if (data.isLhNews) {
          rolePill.textContent = 'PERS';
          rolePill.className = 'hidden sm:inline-block px-1.5 py-0.5 rounded bg-violet-500/20 border border-violet-400/40 text-[9px] font-extrabold uppercase text-zinc-200';
        } else {
          rolePill.textContent = 'WARGA';
          rolePill.className = 'hidden sm:inline-block px-1.5 py-0.5 rounded bg-white/10 text-[9px] font-bold uppercase text-zinc-300';
        }
      }
      const showRedaksi = Boolean(data.canAccessNewsPanel || data.isOwner || data.isLhNews);
      if (navPanelSlot) {
        navPanelSlot.innerHTML = showRedaksi
          ? '<a id="news-nav-panel-btn" href="/news-panel" class="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-violet-500/20 hover:bg-violet-500/30 border border-violet-400/40 text-xs font-bold text-zinc-200 transition-colors"><span>Redaksi LHNews</span></a>'
          : '';
      }
      if (drawerPanelSlot) {
        drawerPanelSlot.innerHTML = showRedaksi
          ? '<a id="news-drawer-panel-btn" href="/news-panel" class="min-h-[44px] px-3.5 py-2.5 rounded-xl bg-violet-500/20 hover:bg-violet-500/30 border border-violet-400/40 flex items-center justify-between text-sm font-bold text-zinc-200"><span>Redaksi LHNews</span><span class="text-[10px] uppercase">Pers</span></a>'
          : '';
      }
    } catch {}
  }

  function renderBreakingTicker(list) {
    const el = $('news-breaking-ticker');
    if (!el) return;
    const breaking = list.filter((a) => a.is_breaking);
    const items = breaking.length ? breaking : list.slice(0, 3);
    if (items.length === 0) {
      el.innerHTML = '<span>Selamat datang di LHNews — Koran Digital Resmi LogHorizon City.</span>';
      return;
    }
    const html = items
      .map((a) => `<button type="button" data-open-slug="${escapeHtml(a.slug)}" class="news-open-btn hover:text-violet-300 transition-colors cursor-pointer text-left">🔴 ${escapeHtml(a.title)} <span class="text-rose-300/75 font-mono text-[10px]">(${escapeHtml(a.category)})</span></button>`)
      .join('<span class="text-rose-500/60">•</span>');
    el.innerHTML = items.length > 1 ? `${html}<span class="text-rose-500/60">•</span>${html}` : html;
    el.querySelectorAll('.news-open-btn').forEach((b) => {
      b.addEventListener('click', () => openArticleReader(b.getAttribute('data-open-slug')));
    });
  }

  function getFilteredArticles() {
    const q = searchQuery.trim().toLowerCase();
    return allArticles.filter((a) => {
      const catOk = activeCategory === 'Semua' || a.category === activeCategory;
      if (!catOk) return false;
      if (!q) return true;
      return `${a.title} ${a.summary} ${a.category} ${a.author_ic_name}`.toLowerCase().includes(q);
    });
  }

  function renderNewsList() {
    const heroEl = $('news-hero-headline');
    const gridEl = $('news-articles-grid');
    const emptyEl = $('news-empty-state');
    const countEl = $('news-total-count');
    const filtered = getFilteredArticles();

    if (countEl) countEl.textContent = `${filtered.length} Artikel`;

    if (filtered.length === 0) {
      if (heroEl) heroEl.innerHTML = '';
      if (gridEl) gridEl.innerHTML = '';
      emptyEl?.classList.remove('hidden');
      return;
    }
    emptyEl?.classList.add('hidden');

    const [hero, ...rest] = filtered;
    if (heroEl && hero) {
      const safeImg = escapeHtml(safeMediaUrl(hero.cover_image, './assets/vehicle-placeholder.svg'));
      heroEl.innerHTML = `
        <article class="rounded-3xl pro-card overflow-hidden grid grid-cols-1 lg:grid-cols-12 border-white/15 hover:border-violet-400/40 transition-colors group">
          <div class="lg:col-span-7 relative aspect-video lg:aspect-auto lg:min-h-[320px] bg-[#0c0c10] overflow-hidden">
            <img src="${safeImg}" onerror="this.onerror=null;this.src='./assets/vehicle-placeholder.svg';" alt="${escapeHtml(hero.title)}" class="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105" />
            <div class="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-transparent"></div>
            <div class="absolute top-4 left-4 flex flex-wrap gap-1.5">
              ${hero.is_breaking ? '<span class="px-2.5 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-extrabold uppercase tracking-wider">BREAKING</span>' : ''}
              <span class="px-2.5 py-0.5 rounded-full bg-black/70 border border-white/15 text-[10px] font-bold uppercase text-violet-300">${escapeHtml(hero.category)}</span>
            </div>
          </div>
          <div class="lg:col-span-5 p-6 sm:p-8 flex flex-col justify-between gap-4">
            <div class="space-y-3">
              <div class="text-[11px] font-mono text-zinc-400">${escapeHtml(formatWib(hero.created_at))} • 👁️ ${hero.views || 0} pembaca</div>
              <h1 class="font-serif text-2xl sm:text-3xl font-extrabold text-white leading-tight group-hover:text-zinc-200 transition-colors">${escapeHtml(hero.title)}</h1>
              <p class="text-sm text-zinc-300 leading-relaxed">${escapeHtml(hero.summary || '')}</p>
            </div>
            <div class="pt-4 border-t border-white/10 flex flex-wrap items-center justify-between gap-3">
              <div class="text-xs text-zinc-400">Oleh: <strong class="text-zinc-200">${escapeHtml(hero.author_ic_name)}</strong></div>
              <button type="button" data-open-slug="${escapeHtml(hero.slug)}" class="news-open-btn min-h-[40px] px-4 py-2 rounded-xl lh-btn-primary text-xs font-extrabold cursor-pointer transition-colors">
                Baca Berita →
              </button>
            </div>
          </div>
        </article>`;
      heroEl.querySelectorAll('.news-open-btn').forEach((b) => {
        b.addEventListener('click', () => openArticleReader(b.getAttribute('data-open-slug')));
      });
    }

    const cardsList = rest.length > 0 ? rest : [];
    if (gridEl) {
      gridEl.innerHTML = cardsList.map((a) => {
        const safeImg = escapeHtml(safeMediaUrl(a.cover_image, './assets/vehicle-placeholder.svg'));
        return `
          <article class="rounded-2xl pro-card overflow-hidden flex flex-col justify-between hover:border-violet-400/35 transition-colors group">
            <div>
              <div class="relative aspect-video bg-[#0c0c10] overflow-hidden">
                <img src="${safeImg}" onerror="this.onerror=null;this.src='./assets/vehicle-placeholder.svg';" alt="${escapeHtml(a.title)}" loading="lazy" decoding="async" class="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105" />
                <div class="absolute top-3 left-3 flex flex-wrap gap-1.5">
                  ${a.is_breaking ? '<span class="px-2 py-0.5 rounded-full bg-rose-600 text-white text-[9px] font-extrabold uppercase">BREAKING</span>' : ''}
                  <span class="px-2 py-0.5 rounded-full bg-black/75 border border-white/15 text-[10px] font-bold text-violet-300">${escapeHtml(a.category)}</span>
                </div>
              </div>
              <div class="p-5 space-y-2">
                <div class="text-[11px] font-mono text-zinc-400">${escapeHtml(formatWib(a.created_at))} • 👁️ ${a.views || 0}</div>
                <h3 class="font-serif text-lg font-bold text-white leading-snug line-clamp-2 group-hover:text-zinc-200 transition-colors">${escapeHtml(a.title)}</h3>
                <p class="text-xs text-zinc-400 leading-relaxed line-clamp-3">${escapeHtml(a.summary || '')}</p>
              </div>
            </div>
            <div class="px-5 pb-5 pt-3 border-t border-white/10 flex items-center justify-between gap-2">
              <span class="text-[11px] text-zinc-400 truncate">Oleh: <strong class="text-zinc-200">${escapeHtml(a.author_ic_name)}</strong></span>
              <button type="button" data-open-slug="${escapeHtml(a.slug)}" class="news-open-btn px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-violet-500 hover:text-black border border-white/10 text-xs font-bold text-white transition-colors shrink-0 cursor-pointer">
                Baca →
              </button>
            </div>
          </article>`;
      }).join('');
      gridEl.querySelectorAll('.news-open-btn').forEach((b) => {
        b.addEventListener('click', () => openArticleReader(b.getAttribute('data-open-slug')));
      });
    }
  }

  function syncReaderReactions(r = {}, activeReaction = null) {
    if ($('react-count-like')) $('react-count-like').textContent = String(Number(r.like || 0));
    if ($('react-count-shock')) $('react-count-shock').textContent = String(Number(r.shock || 0));
    if ($('react-count-laugh')) $('react-count-laugh').textContent = String(Number(r.laugh || 0));

    const activeStyles = {
      like: ['bg-emerald-500/25', 'border-emerald-400/70', 'ring-1', 'ring-emerald-400/40', 'text-emerald-100'],
      shock: ['bg-violet-500/25', 'border-violet-400/70', 'ring-1', 'ring-violet-400/40', 'text-zinc-100'],
      laugh: ['bg-indigo-500/25', 'border-indigo-400/70', 'ring-1', 'ring-indigo-400/40', 'text-indigo-100'],
    };

    document.querySelectorAll('.reader-react-btn').forEach((btn) => {
      const type = btn.getAttribute('data-react');
      const isSelected = Boolean(activeReaction && type === activeReaction);
      btn.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
      Object.values(activeStyles).flat().forEach((cls) => btn.classList.remove(cls));
      btn.classList.toggle('bg-white/[0.05]', !isSelected);
      btn.classList.toggle('border-white/15', !isSelected);
      btn.classList.toggle('text-zinc-200', !isSelected);
      if (isSelected && activeStyles[type]) {
        btn.classList.add(...activeStyles[type]);
      }
    });
  }

  function closeArticleReader() {
    const modal = $('news-reader-modal');
    if (!modal) return;
    modal.classList.remove('open');
    modal.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('modal-open');
    setTimeout(() => {
      if (!modal.classList.contains('open')) modal.classList.add('hidden');
    }, 220);
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has('slug')) {
        url.searchParams.delete('slug');
        window.history.replaceState({}, '', `${url.pathname}${url.search}`);
      }
    } catch {}
  }

  async function openArticleReader(slugOrId) {
    const modal = $('news-reader-modal');
    if (!modal || !slugOrId) return;
    const localMatch = allArticles.find((a) => a.slug === slugOrId || String(a.id) === String(slugOrId));
    if (localMatch) populateReaderModal(localMatch);
    modal.classList.remove('hidden');
    modal.setAttribute('aria-hidden', 'false');
    requestAnimationFrame(() => modal.classList.add('open'));
    document.body.classList.add('modal-open');

    try {
      const res = await fetch(`/api/news?slug=${encodeURIComponent(slugOrId)}&t=${Date.now()}`, {
        credentials: 'include',
        cache: 'no-store',
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.success && data.article) {
          currentArticle = data.article;
          const idx = allArticles.findIndex((x) => x.id === data.article.id);
          if (idx >= 0) allArticles[idx] = data.article;
          populateReaderModal(data.article);
          renderNewsList();
        }
      }
    } catch {}
  }

  function populateReaderModal(article) {
    currentArticle = article;
    if ($('reader-cover')) $('reader-cover').src = safeMediaUrl(article.cover_image, './assets/vehicle-placeholder.svg');
    if ($('reader-breaking-pill')) $('reader-breaking-pill').classList.toggle('hidden', !article.is_breaking);
    if ($('reader-category')) $('reader-category').textContent = article.category || 'Berita';
    if ($('reader-title')) $('reader-title').textContent = article.title || '';
    if ($('reader-author')) $('reader-author').textContent = `Oleh: ${article.author_ic_name || 'Redaksi'} — ${article.author_role_title || 'Pewarta Berita Kota LOGHORIZON CITY'}`;
    if ($('reader-meta')) $('reader-meta').textContent = `${formatWib(article.created_at)} • 👁️ ${article.views || 0} kali dibaca`;
    if ($('reader-summary')) {
      $('reader-summary').textContent = article.summary || '';
      $('reader-summary').classList.toggle('hidden', !article.summary);
    }
    if ($('reader-content')) {
      const paragraphs = String(article.content || '')
        .split(/\r?\n\s*\r?\n|\r?\n/)
        .map((p) => p.trim())
        .filter(Boolean);
      $('reader-content').innerHTML = paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join('');
    }
    syncReaderReactions(article.reactions || {}, article.userReaction || null);
  }

  async function loadNews() {
    try {
      const res = await fetch(`/api/news?t=${Date.now()}`, { cache: 'no-store' });
      const data = await res.json();
      if (res.ok && data?.success && Array.isArray(data.articles)) {
        allArticles = data.articles;
        renderBreakingTicker(allArticles);
        renderNewsList();
      }
    } catch {
      if ($('news-hero-headline')) {
        $('news-hero-headline').innerHTML = '<div class="rounded-2xl pro-card p-6 text-center text-sm text-rose-300">Gagal memuat koran digital dari server.</div>';
      }
    }
  }

  function initControls() {
    document.querySelectorAll('.news-filter-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeCategory = btn.getAttribute('data-news-cat') || 'Semua';
        document.querySelectorAll('.news-filter-btn').forEach((b) => {
          const active = b === btn;
          b.classList.toggle('active', active);
          b.classList.toggle('font-bold', active);
          b.classList.toggle('text-zinc-300', !active);
        });
        renderNewsList();
      });
    });

    $('news-search-input')?.addEventListener('input', (e) => {
      searchQuery = e.target.value || '';
      renderNewsList();
    });

    $('close-news-reader-btn')?.addEventListener('click', closeArticleReader);
    $('news-reader-modal')?.addEventListener('click', (e) => {
      if (e.target === $('news-reader-modal')) closeArticleReader();
    });

    const newsDrawer = $('news-mobile-drawer');
    const newsBackdrop = $('news-mobile-backdrop');
    const openNewsDrawer = () => {
      newsDrawer?.classList.remove('hidden');
      newsDrawer?.classList.add('flex');
      requestAnimationFrame(() => newsDrawer?.classList.remove('translate-x-full'));
      newsDrawer?.setAttribute('aria-hidden', 'false');
      newsBackdrop?.classList.remove('hidden');
      document.body.classList.add('modal-open');
    };
    const closeNewsDrawer = () => {
      newsDrawer?.classList.add('translate-x-full');
      newsDrawer?.setAttribute('aria-hidden', 'true');
      newsBackdrop?.classList.add('hidden');
      setTimeout(() => {
        if (newsDrawer?.classList.contains('translate-x-full')) {
          newsDrawer.classList.add('hidden');
          newsDrawer.classList.remove('flex');
        }
      }, 220);
      if (!$('news-reader-modal')?.classList.contains('open')) {
        document.body.classList.remove('modal-open');
      }
    };
    $('news-mobile-menu-btn')?.addEventListener('click', openNewsDrawer);
    $('news-mobile-drawer-close')?.addEventListener('click', closeNewsDrawer);
    newsBackdrop?.addEventListener('click', closeNewsDrawer);
    newsDrawer?.querySelectorAll('a').forEach((a) => a.addEventListener('click', closeNewsDrawer));

    $('news-mobile-search-btn')?.addEventListener('click', () => {
      const inp = $('news-search-input');
      if (!inp) return;
      inp.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setTimeout(() => inp.focus(), 220);
    });

    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && String(e.key || '').toLowerCase() === 'k') {
        const inp = $('news-search-input');
        if (inp) {
          e.preventDefault();
          inp.scrollIntoView({ behavior: 'smooth', block: 'center' });
          setTimeout(() => inp.focus(), 160);
        }
        return;
      }
      if (e.key !== 'Escape') return;
      if ($('news-reader-modal')?.classList.contains('open')) {
        closeArticleReader();
      }
      if (newsDrawer && !newsDrawer.classList.contains('translate-x-full')) {
        closeNewsDrawer();
      }
    });

    $('reader-copy-link-btn')?.addEventListener('click', async () => {
      if (!currentArticle?.slug) return;
      const shareUrl = `${window.location.origin}/news?slug=${encodeURIComponent(currentArticle.slug)}`;
      try {
        await navigator.clipboard.writeText(shareUrl);
      } catch {
        const ta = document.createElement('textarea');
        ta.value = shareUrl;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
      showToast('Link berita disalin! Bagikan ke Discord warga.');
    });

    document.querySelectorAll('.reader-react-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!currentArticle?.id) return;
        const reaction = btn.getAttribute('data-react');
        btn.disabled = true;
        try {
          const res = await fetch('/api/news', {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'react', id: currentArticle.id, reaction }),
          });
          const data = await res.json().catch(() => ({}));
          if (res.ok && data?.success && data.reactions) {
            currentArticle.reactions = data.reactions;
            currentArticle.userReaction = data.userReaction || null;
            const idx = allArticles.findIndex((x) => x.id === currentArticle.id);
            if (idx >= 0) allArticles[idx] = { ...allArticles[idx], reactions: data.reactions };
            syncReaderReactions(data.reactions, data.userReaction || null);
            showToast(data.message || 'Reaksi Anda diperbarui.');
          } else {
            showToast(data?.message || 'Gagal mencatat reaksi.', true);
          }
        } catch {
          showToast('Gagal menghubungi server LHNews.', true);
        } finally {
          btn.disabled = false;
        }
      });
    });
  }

  async function init() {
    Shared.registerServiceWorker?.();
    setEditionDate();
    initControls();
    if (typeof BroadcastChannel !== 'undefined') {
      new BroadcastChannel('lhcity_cms_sync').addEventListener('message', (e) => {
        if (e.data?.type === 'CMS_UPDATED' || e.data?.type === 'NEWS_UPDATED') {
          loadNews().catch(() => {});
        }
      });
    }
    await Promise.allSettled([syncAuthSession(), loadNews()]);
    const slugParam = new URLSearchParams(window.location.search).get('slug');
    if (slugParam) {
      openArticleReader(slugParam);
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
