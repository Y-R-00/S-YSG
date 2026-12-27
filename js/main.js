/**
 * SHAHEEN - YS | Main Script
 * Cinematic interactions with GSAP + ScrollTrigger
 */

(function () {
  'use strict';

  // Register GSAP plugins
  gsap.registerPlugin(ScrollTrigger);

  // ========================================
  // PRELOADER
  // ========================================
  const preloader = document.getElementById('preloader');
  const progressBar = document.querySelector('.loader-progress');
  let progress = 0;

  const loadInterval = setInterval(() => {
    progress += Math.random() * 15 + 5;
    if (progress >= 100) {
      progress = 100;
      clearInterval(loadInterval);
      setTimeout(() => {
        preloader.classList.add('hidden');
        document.body.classList.add('loaded');
        initAnimations();
      }, 400);
    }
    progressBar.style.width = progress + '%';
  }, 120);

  // Fallback: hide after 3s max
  setTimeout(() => {
    if (!preloader.classList.contains('hidden')) {
      clearInterval(loadInterval);
      progressBar.style.width = '100%';
      preloader.classList.add('hidden');
      document.body.classList.add('loaded');
      initAnimations();
    }
  }, 3000);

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
    mobileMenu.classList.toggle('open');
    navToggle.classList.toggle('active');
  });

  mobileMenu.querySelectorAll('a').forEach((link) => {
    link.addEventListener('click', () => {
      mobileMenu.classList.remove('open');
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
      } catch (e) {
        projects = [];
      }
    }

    // Also try fetch from data/projects.json (for permanent projects)
    fetch('data/projects.json')
      .then((res) => {
        if (res.ok) return res.json();
        return [];
      })
      .then((jsonProjects) => {
        if (Array.isArray(jsonProjects) && jsonProjects.length > 0) {
          // Merge: JSON projects first, then local ones not already present
          const jsonIds = new Set(jsonProjects.map((p) => p.id || p.name));
          const localOnly = projects.filter((p) => !jsonIds.has(p.id || p.name));
          projects = [...jsonProjects, ...localOnly];
        }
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
        <img src="${p.image || 'https://i.postimg.cc/QMsWd9N1/shaheen-ys.png'}" alt="${p.name}" class="project-image" loading="lazy" onerror="this.src='https://i.postimg.cc/QMsWd9N1/shaheen-ys.png'" />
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
          <a href="${p.link || '#'}" target="_blank" rel="noopener" class="project-link">
            عرض المشروع →
          </a>
        </div>
      </article>
    `
      )
      .join('');

    // Animate cards on appear
    gsap.from('.project-card', {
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

    // Hero entrance
    const tl = gsap.timeline({ defaults: { ease: 'power3.out' } });

    tl.from('.hero-logo-wrapper', {
      scale: 0.6,
      opacity: 0,
      duration: 1.2,
    })
      .from(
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

    // About section
    gsap.from('.about-image', {
      x: -60,
      opacity: 0,
      duration: 1,
      ease: 'power3.out',
      scrollTrigger: {
        trigger: '.about-grid',
        start: 'top 75%',
      },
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

  // Load projects on start
  loadProjects();
})();
