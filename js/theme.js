/**
 * Light and dark mode. Follows the device until someone picks the other one,
 * then remembers that in this browser. Loaded in <head>, before the page is
 * drawn, so it never flashes the wrong colors.
 */
(function () {
  'use strict';

  const KEY = 'lbw:theme';
  const device = matchMedia('(prefers-color-scheme: dark)');
  const deviceTheme = () => (device.matches ? 'dark' : 'light');

  // Storage can be blocked; the switch then lasts for the visit.
  let picked = null;
  try {
    picked = localStorage.getItem(KEY);
  } catch {}
  if (picked !== 'light' && picked !== 'dark') picked = null;

  function apply() {
    const theme = picked || deviceTheme();
    const label = `Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`;
    document.documentElement.dataset.theme = theme;
    for (const button of document.querySelectorAll('.theme-switch')) {
      button.setAttribute('aria-label', label);
      button.title = label;
    }
  }

  function toggle() {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    picked = next === deviceTheme() ? null : next; // back to matching the device: follow it again
    try {
      if (picked) localStorage.setItem(KEY, picked);
      else localStorage.removeItem(KEY);
    } catch {}
    apply();
  }

  apply();
  device.addEventListener('change', apply);
  document.addEventListener('DOMContentLoaded', () => {
    for (const button of document.querySelectorAll('.theme-switch')) button.addEventListener('click', toggle);
    apply();
  });
})();
