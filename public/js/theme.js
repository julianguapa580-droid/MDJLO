/* Tema compartido del sitio público y la aplicación. */
(() => {
  const STORAGE_KEY = 'asistemuni-theme';
  const icons = {
    light: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.42 1.42M17.65 17.65l1.42 1.42M2 12h2M20 12h2M4.93 19.07l1.42-1.42M17.65 6.35l1.42-1.42"/>',
    dark: '<path d="M20.9 13A9 9 0 0 1 11 3.1 9 9 0 1 0 20.9 13Z"/>',
  };

  function getTheme() {
    try {
      return localStorage.getItem(STORAGE_KEY) === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  }

  function applyTheme(theme, persist = false) {
    const selected = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.dataset.theme = selected;
    document.querySelectorAll('[data-theme-toggle]').forEach((button) => {
      const next = selected === 'dark' ? 'light' : 'dark';
      button.setAttribute('aria-label', `Cambiar a modo ${next === 'dark' ? 'oscuro' : 'claro'}`);
      button.title = `Cambiar a modo ${next === 'dark' ? 'oscuro' : 'claro'}`;
      const icon = button.querySelector('[data-theme-icon]');
      if (icon) icon.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[selected]}</svg>`;
      const label = button.querySelector('[data-theme-label]');
      if (label) label.textContent = `Modo ${next === 'dark' ? 'oscuro' : 'claro'}`;
    });
    if (persist) {
      try {
        localStorage.setItem(STORAGE_KEY, selected);
      } catch {
        /* El tema sigue aplicándose aunque el navegador bloquee el almacenamiento. */
      }
    }
  }

  function applyContrast(value) {
    document.documentElement.dataset.contrast = value === 'alto' ? 'alto' : 'normal';
  }

  async function loadContrast() {
    try {
      const response = await fetch('/api/publico', { headers: { Accept: 'application/json' }, cache: 'no-store' });
      if (!response.ok) return;
      const data = await response.json();
      applyContrast(data.muni?.contraste_color);
    } catch {
      applyContrast('normal');
    }
  }

  document.addEventListener('click', (event) => {
    if (!event.target.closest('[data-theme-toggle]')) return;
    applyTheme(getTheme() === 'dark' ? 'light' : 'dark', true);
  });
  window.addEventListener('storage', (event) => {
    if (event.key === STORAGE_KEY) applyTheme(event.newValue === 'dark' ? 'dark' : 'light');
  });
  window.AppTheme = {
    get: getTheme,
    set: (theme) => applyTheme(theme, true),
    refresh: () => applyTheme(getTheme()),
    setContrast: applyContrast,
  };
  applyTheme(getTheme());
  loadContrast();
})();
