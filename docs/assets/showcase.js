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
  {
    style: 'subtle',
    label: 'Obsidian · 34%',
    colors: ['#58a6ff', '#bc8cff', '#58a6ff', '#39c5cf', '#3fb950']
  },
  {
    style: 'balanced',
    label: 'Tokyo Night · 60%',
    colors: ['#7aa2f7', '#bb9af7', '#7aa2f7', '#7dcfff', '#9ece6a']
  },
  {
    style: 'vivid',
    label: 'Cyber Synth · 90%',
    colors: ['#ff5cff', '#ff5cff', '#62f6ff', '#62f6ff', '#7dffb2']
  }
];

if (rgbWindow && rgbLabel && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
  let rgbDemoIndex = 1;
  window.setInterval(() => {
    rgbDemoIndex = (rgbDemoIndex + 1) % rgbDemos.length;
    const demo = rgbDemos[rgbDemoIndex];
    rgbWindow.dataset.rgbDemo = demo.style;
    demo.colors.forEach((color, index) => rgbWindow.style.setProperty(`--rgb-demo-${index + 1}`, color));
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
