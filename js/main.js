/**
 * SHAHEEN - YS | Main Script
 * Cinematic interactions with GSAP + ScrollTrigger
 */

(function () {
  'use strict';

  const hasGsap = typeof window.gsap !== 'undefined';
  if (hasGsap && window.ScrollTrigger) {
    gsap.registerPlugin(ScrollTrigger);
  }

  // ========================================
  // CURSOR GLOW
  // ========================================
  const cursorGlow = document.querySelector('.cursor-glow');
  let mouseX = 0, mouseY = 0;
  let glowX = 0, glowY = 0;

  document.addEventListener('mousemove', (e) => {
    mouseX = e.clientX;
    mouseY = e.clientY;
  });

  function animateCursor() {
    glowX += (mouseX - glowX) * 0.08;
    glowY += (mouseY - glowY) * 0.08;
    cursorGlow.style.left = glowX + 'px';
    cursorGlow.style.top = glowY + 'px';
    requestAnimationFrame(animateCursor);
  }
  animateCursor();

  // ========================================
  // NAVBAR
  // ========================================
  const navbar = document.getElementById('navbar');
  const navToggle = document.getElementById('navToggle');
  const mobileMenu = document.getElementById('mobileMenu');

  window.addEventListener('scroll', () => {
    if (window.scrollY > 60) {
      navbar.classList.add('scrolled');
    } else {
      navbar.classList.remove('scrolled');
    }
  });

  // Active nav link on scroll
  const sections = document.querySelectorAll('section[id]');
  const navLinks = document.querySelectorAll('.nav-link');

  window.addEventListener('scroll', () => {
    let current = '';
    sections.forEach((section) => {
      const sectionTop = section.offsetTop - 120;
      if (window.scrollY >= sectionTop) {
        current = section.getAttribute('id');
      }
    });
    navLinks.forEach((link) => {
      link.classList.remove('active');
      if (link.getAttribute('href') === '#' + current) {
        link.classList.add('active');
      }
    });
  });

  // Mobile menu
  navToggle.addEventListener('click', () => {
    const isOpen = mobileMenu.classList.toggle('open');
    navToggle.classList.toggle('active', isOpen);
    navToggle.setAttribute('aria-expanded', String(isOpen));
    mobileMenu.setAttribute('aria-hidden', String(!isOpen));
  });

  mobileMenu.querySelectorAll('a').forEach((link) => {
    link.addEventListener('click', () => {
      mobileMenu.classList.remove('open');
      navToggle.classList.remove('active');
      navToggle.setAttribute('aria-expanded', 'false');
      mobileMenu.setAttribute('aria-hidden', 'true');
    });
  });

  // ========================================
  // PARTICLES (simple canvas)
  // ========================================
  function createParticles() {
    const container = document.getElementById('particles');
    if (!container) return;

    const canvas = document.createElement('canvas');
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.position = 'absolute';
    canvas.style.top = '0';
    canvas.style.left = '0';
    container.appendChild(canvas);

    const ctx = canvas.getContext('2d');
    let width, height;
    const particles = [];
    const count = 40;

    function resize() {
      width = canvas.width = container.offsetWidth;
      height = canvas.height = container.offsetHeight;
    }

    class Particle {
      constructor() {
        this.reset();
      }
      reset() {
        this.x = Math.random() * width;
        this.y = Math.random() * height;
        this.size = Math.random() * 1.5 + 0.5;
        this.speedX = (Math.random() - 0.5) * 0.3;
        this.speedY = (Math.random() - 0.5) * 0.3;
        this.opacity = Math.random() * 0.4 + 0.1;
      }
      update() {
        this.x += this.speedX;
        this.y += this.speedY;
        if (this.x < 0 || this.x > width || this.y < 0 || this.y > height) {
          this.reset();
        }
      }
      draw() {
        ctx.beginPath();
        ctx.arc(this.x, this.y, this.size, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255, 255, 255, ${this.opacity})`;
        ctx.fill();
      }
    }

    function init() {
      resize();
      for (let i = 0; i < count; i++) {
        particles.push(new Particle());
      }
    }

    function animate() {
      ctx.clearRect(0, 0, width, height);
      particles.forEach((p) => {
        p.update();
        p.draw();
      });
      // Draw subtle connections
      for (let i = 0; i < particles.length; i++) {
        for (let j = i + 1; j < particles.length; j++) {
          const dx = particles[i].x - particles[j].x;
          const dy = particles[i].y - particles[j].y;
          const dist = Math.sqrt(dx * dx + dy * dy);
          if (dist < 120) {
            ctx.beginPath();
            ctx.moveTo(particles[i].x, particles[i].y);
            ctx.lineTo(particles[j].x, particles[j].y);
            ctx.strokeStyle = `rgba(255, 255, 255, ${0.05 * (1 - dist / 120)})`;
            ctx.lineWidth = 0.5;
            ctx.stroke();
          }
        }
      }
      requestAnimationFrame(animate);
    }

    window.addEventListener('resize', resize);
    init();
    animate();
  }

  // ========================================
  // PROJECTS DATA & MANAGEMENT
  // ========================================
  const STORAGE_KEY = 'shaheen_projects';

  // Default / sample projects (can be empty)
  let projects = [];

  // Try load from localStorage first (for client-side added projects)
  function loadProjects() {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored) {
      try {
        projects = JSON.parse(stored);
        if (!Array.isArray(projects)) projects = [];
      } catch (e) {
        projects = [];
      }
    }

    // Prefer persistent server-managed projects; static hosting still uses the JSON file.
    Promise.all([
      fetch('/api/projects').then((res) => res.ok ? res.json() : []).catch(() => []),
      fetch('data/projects.json').then((res) => res.ok ? res.json() : []).catch(() => []),
    ])
      .then(([serverProjects, staticProjects]) => {
        const serverIds = new Set(serverProjects.map((p) => p.id || p.name));
        const knownIds = new Set([...serverProjects, ...staticProjects].map((p) => p.id || p.name));
        projects = [
          ...serverProjects.filter((p) => !p.status || p.status === 'published'),
          ...staticProjects.filter((p) => !serverIds.has(p.id || p.name) && (!p.status || p.status === 'published')),
          ...projects.filter((p) => !knownIds.has(p.id || p.name)),
        ];
        renderProjects();
      })
      .catch(() => {
        renderProjects();
      });
  }

  function saveProjects() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(projects));
  }

  function renderProjects() {
    const grid = document.getElementById('projectsGrid');
    if (!grid) return;

    if (projects.length === 0) {
      grid.innerHTML = `
        <div class="project-placeholder">
          <div class="placeholder-icon">+</div>
          <h3>أضف مشروعك الأول</h3>
          <p>استخدم زر "إضافة مشروع جديد" أدناه أو عدّل ملف <code>data/projects.json</code></p>
        </div>
      `;
      return;
    }

    grid.innerHTML = projects
      .map(
        (p, i) => `
      <article class="project-card" data-index="${i}">
        <img src="${safeProjectUrl(p.image, true)}" alt="${escapeHtml(p.name || '')}" class="project-image" loading="lazy" onerror="this.remove()" />
        <div class="project-body">
          <h3>${escapeHtml(p.name)}</h3>
          <p>${escapeHtml(p.description || '')}</p>
          ${
            p.tags && p.tags.length
              ? `<div class="project-tags">${p.tags
                  .map((t) => `<span class="project-tag">${escapeHtml(t.trim())}</span>`)
                  .join('')}</div>`
              : ''
          }
          <a href="${safeProjectUrl(p.link, false)}" target="_blank" rel="noopener" class="project-link">
            عرض المشروع →
          </a>
        </div>
      </article>
    `
      )
      .join('');

    // Animate cards on appear when GSAP is available.
    if (hasGsap) gsap.from('.project-card', {
      opacity: 0,
      y: 40,
      duration: 0.7,
      stagger: 0.12,
      ease: 'power3.out',
      scrollTrigger: {
        trigger: '#projectsGrid',
        start: 'top 80%',
      },
    });
  }

  function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }

  function safeProjectUrl(value, image) {
    const fallback = image ? 'https://i.postimg.cc/QMsWd9N1/shaheen-ys.png' : '#';
    if (typeof value !== 'string' || value.length > 2_000) return fallback;
    try {
      const url = new URL(value, window.location.origin);
      if (!['http:', 'https:'].includes(url.protocol)) return fallback;
      if (url.origin === window.location.origin && !url.pathname.startsWith('/uploads/')) return fallback;
      return escapeHtml(url.href);
    } catch {
      return fallback;
    }
  }

  // Same-origin web search and text-to-speech tools share the portfolio's server API.
  const toolsForm = document.getElementById('portfolioSearchForm');
  const ttsForm = document.getElementById('portfolioTtsForm');
  const toolResults = document.getElementById('portfolioToolResults');
  if (toolsForm && toolResults) {
    toolsForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      const query = document.getElementById('portfolioSearch').value.trim();
      toolResults.textContent = 'جارٍ البحث...';
      try {
        const response = await fetch('/api/search', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ query }),
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'تعذر إكمال البحث.');
        toolResults.replaceChildren();
        (data.results || []).forEach((result) => {
          const link = document.createElement('a');
          link.href = safeProjectUrl(result.url, false);
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
          link.textContent = `${result.title || result.url}${result.snippet ? ` — ${result.snippet}` : ''}`;
          toolResults.append(link);
        });
        if (!data.results?.length) toolResults.textContent = 'لا توجد نتائج.';
      } catch (error) {
        toolResults.textContent = error.message;
      }
    });
  }
  if (ttsForm && toolResults) {
    ttsForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      const text = document.getElementById('portfolioTtsText').value.trim();
      toolResults.textContent = 'جارٍ إنشاء الصوت...';
      try {
        const response = await fetch('/api/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text }),
        });
        if (!response.ok) {
          const data = await response.json();
          throw new Error(data.error || 'تعذر إنشاء الصوت.');
        }
        const audio = document.createElement('audio');
        audio.controls = true;
        audio.src = URL.createObjectURL(await response.blob());
        toolResults.replaceChildren(audio);
      } catch (error) {
        toolResults.textContent = error.message;
      }
    });
  }

  // Add Project Form
  const toggleBtn = document.getElementById('toggleAddPanel');
  const formWrapper = document.getElementById('addFormWrapper');
  const form = document.getElementById('addProjectForm');
  const cancelBtn = document.getElementById('cancelAdd');

  if (toggleBtn) {
    toggleBtn.addEventListener('click', () => {
      formWrapper.classList.toggle('open');
    });
  }

  if (cancelBtn) {
    cancelBtn.addEventListener('click', () => {
      formWrapper.classList.remove('open');
      form.reset();
    });
  }

  if (form) {
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const formData = new FormData(form);
      const tagsRaw = formData.get('tags') || '';
      const newProject = {
        id: Date.now().toString(),
        name: formData.get('name').trim(),
        image: formData.get('image').trim(),
        description: formData.get('description').trim(),
        link: formData.get('link').trim(),
        tags: tagsRaw
          ? tagsRaw.split(',').map((t) => t.trim()).filter(Boolean)
          : [],
      };

      projects.unshift(newProject);
      saveProjects();
      renderProjects();
      form.reset();
      formWrapper.classList.remove('open');

      // Scroll to projects
      document.getElementById('projects').scrollIntoView({ behavior: 'smooth' });
    });
  }

  // ========================================
  // GSAP ANIMATIONS
  // ========================================
  function initAnimations() {
    createParticles();
    if (!hasGsap) return;

    // Hero entrance
    const tl = gsap.timeline({ defaults: { ease: 'power3.out' } });

    tl.from(
        '.hero-title .title-line',
        {
          y: 60,
          opacity: 0,
          duration: 0.9,
          stagger: 0.15,
        },
        '-=0.6'
      )
      .from(
        '.hero-subtitle, .hero-name',
        {
          y: 30,
          opacity: 0,
          duration: 0.7,
          stagger: 0.1,
        },
        '-=0.4'
      )
      .from(
        '.hero-cta .btn',
        {
          y: 20,
          opacity: 0,
          duration: 0.6,
          stagger: 0.12,
        },
        '-=0.3'
      )
      .from(
        '.scroll-indicator',
        {
          opacity: 0,
          duration: 0.8,
        },
        '-=0.2'
      );

    // Section headers
    gsap.utils.toArray('.section-header').forEach((header) => {
      gsap.from(header.children, {
        y: 40,
        opacity: 0,
        duration: 0.8,
        stagger: 0.1,
        ease: 'power3.out',
        scrollTrigger: {
          trigger: header,
          start: 'top 85%',
        },
      });
    });

    gsap.from('.about-content > *', {
      x: 40,
      opacity: 0,
      duration: 0.8,
      stagger: 0.12,
      ease: 'power3.out',
      scrollTrigger: {
        trigger: '.about-grid',
        start: 'top 75%',
      },
    });

    // Social cards
    gsap.from('.social-card', {
      y: 30,
      opacity: 0,
      duration: 0.6,
      stagger: 0.06,
      ease: 'power2.out',
      scrollTrigger: {
        trigger: '.social-grid',
        start: 'top 85%',
      },
    });

    // Contact info
    gsap.from('.contact-info > *', {
      x: -30,
      opacity: 0,
      duration: 0.7,
      stagger: 0.1,
      ease: 'power3.out',
      scrollTrigger: {
        trigger: '.contact-grid',
        start: 'top 75%',
      },
    });
  }

  // Start immediately; the portfolio does not depend on a preloader or external animation CDN.
  document.body.classList.add('loaded');
  initAnimations();
  loadProjects();
})();
