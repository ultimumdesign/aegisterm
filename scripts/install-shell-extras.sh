#!/usr/bin/env bash
set -euo pipefail

echo "==> Checking Homebrew..."
if ! command -v brew >/dev/null 2>&1; then
  echo "Homebrew not found. Install from https://brew.sh first."
  exit 1
fi

echo "==> Installing modern CLI, Nerdfonts & DevSecOps companion tools..."
brew install starship atuin zoxide eza bat fzf ripgrep gitleaks semgrep
brew install --cask font-jetbrains-mono-nerd-font || true

echo ""
echo "==> Done! Add these lines to your ~/.zshrc if not already present:"
cat << 'EOF'
eval "$(starship init zsh)"
eval "$(atuin init zsh)"
eval "$(zoxide init zsh)"
alias ls="eza --icons --group-directories-first"
alias cat="bat"
EOF
