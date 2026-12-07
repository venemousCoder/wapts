document.addEventListener('DOMContentLoaded', () => {
  document.addEventListener('click', (event) => {
    const button = event.target.closest('.toggle-password');
    if (!button) return;

    const targetSelector = button.getAttribute('data-target');
    const input = targetSelector
      ? document.querySelector(targetSelector)
      : button.closest('.input-group')?.querySelector('input');

    if (!input) return;

    const isHidden = input.type === 'password';
    input.type = isHidden ? 'text' : 'password';

    const icon = button.querySelector('i');
    if (icon) {
      icon.classList.toggle('fa-eye', !isHidden);
      icon.classList.toggle('fa-eye-slash', isHidden);
    }

    button.setAttribute('aria-label', isHidden ? 'Hide password' : 'Show password');
    button.setAttribute('title', isHidden ? 'Hide password' : 'Show password');
  });
});
