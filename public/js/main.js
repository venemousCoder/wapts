document.addEventListener('DOMContentLoaded', () => {
  // Mobile Top-Nav Drawer Toggle
  const commandNav = document.getElementById('commandNav');
  const navToggle = document.getElementById('sidebarToggle');
  const navCloseBtn = document.getElementById('sidebarCloseBtn');

  if (navToggle && commandNav) {
    navToggle.addEventListener('click', () => {
      commandNav.classList.toggle('show');
    });
  }

  if (navCloseBtn && commandNav) {
    navCloseBtn.addEventListener('click', () => {
      commandNav.classList.remove('show');
    });
  }

  // Initialize Bootstrap Toasts
  const toastElList = document.querySelectorAll('.toast');
  const toastList = [...toastElList].map(toastEl => new bootstrap.Toast(toastEl, {
    autohide: true,
    delay: 5000
  }));
  toastList.forEach(toast => toast.show());

  // Initialize Bootstrap Tooltips
  const tooltipTriggerList = document.querySelectorAll('[data-bs-toggle="tooltip"]');
  [...tooltipTriggerList].map(tooltipTriggerEl => new bootstrap.Tooltip(tooltipTriggerEl));

  // Card Hover Effects (skip cards containing tables or modals to preserve stacking context)
  const cards = document.querySelectorAll('.card');
  cards.forEach(card => {
    if (!card.querySelector('table, .modal')) {
      card.classList.add('card-hover');
    }
  });

  // Global Chart.js Defaults if Chart is defined
  if (typeof Chart !== 'undefined') {
    Chart.defaults.font.family = "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif";
    Chart.defaults.color = "#587061";
    Chart.defaults.plugins.tooltip.backgroundColor = "rgba(9, 45, 25, 0.94)";
    Chart.defaults.plugins.tooltip.borderColor = "rgba(134, 239, 172, 0.35)";
    Chart.defaults.plugins.tooltip.borderWidth = 1;
    Chart.defaults.plugins.tooltip.padding = 12;
    Chart.defaults.plugins.tooltip.cornerRadius = 10;
  }
});
