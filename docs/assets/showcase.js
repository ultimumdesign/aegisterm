const menuToggle = document.querySelector('.menu-toggle');
const navigation = document.querySelector('.site-nav');

menuToggle?.addEventListener('click', () => {
  const open = menuToggle.getAttribute('aria-expanded') !== 'true';
  menuToggle.setAttribute('aria-expanded', String(open));
  navigation.classList.toggle('open', open);
});

navigation?.querySelectorAll('a').forEach(link => {
  link.addEventListener('click', () => {
    menuToggle?.setAttribute('aria-expanded', 'false');
    navigation.classList.remove('open');
  });
});

const revealObserver = new IntersectionObserver(entries => {
  for (const entry of entries) {
    if (!entry.isIntersecting) continue;
    entry.target.classList.add('visible');
    revealObserver.unobserve(entry.target);
  }
}, { threshold: 0.12 });

document.querySelectorAll('.reveal').forEach((element, index) => {
  element.style.transitionDelay = `${Math.min(index % 3, 2) * 70}ms`;
  revealObserver.observe(element);
});

const rgbWindow = document.querySelector('.app-window');
const rgbLabel = document.querySelector('.rgb-demo-label');
const rgbDemos = [
  { style: 'subtle', label: 'Subtle · 34%' },
  { style: 'balanced', label: 'Balanced · 60%' },
  { style: 'vivid', label: 'Vivid · 90%' }
];

if (rgbWindow && rgbLabel && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
  let rgbDemoIndex = 1;
  window.setInterval(() => {
    rgbDemoIndex = (rgbDemoIndex + 1) % rgbDemos.length;
    const demo = rgbDemos[rgbDemoIndex];
    rgbWindow.dataset.rgbDemo = demo.style;
    rgbLabel.textContent = `RGB Edge · ${demo.label}`;
  }, 3200);
}

document.querySelectorAll('[data-copy]').forEach(button => {
  button.addEventListener('click', async () => {
    const original = button.textContent;
    await navigator.clipboard.writeText(button.dataset.copy);
    button.textContent = 'Copied';
    window.setTimeout(() => {
      button.textContent = original;
    }, 1400);
  });
});
