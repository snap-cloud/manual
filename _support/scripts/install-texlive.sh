#!/usr/bin/env bash
# Install the TeX Live packages the PDF build needs.
#
# The PDF template uses \DocumentMetadata{tagging=on, ...}, which needs a
# current TeX Live (2026+). The TeX Live in distro package managers
# (apt, dnf, ...) is usually years behind and fails with errors like
#   LaTeX Error: The key 'document/metadata/tagging' is unknown
# so this script installs the current release from CTAN instead, with the
# same package list CI uses (_latex-template/texlive-packages.txt).
#
# Usage:
#   _support/scripts/install-texlive.sh
#
# If a user-writable `tlmgr` is already on PATH (MacTeX, TinyTeX, an earlier
# run of this script), the packages are added to that install. Otherwise a
# minimal TeX Live is installed into $TEXLIVE_DIR (default: ~/texlive).
#
# Environment:
#   TEXLIVE_DIR         where to install a new TeX Live (default ~/texlive)
#   TEXLIVE_REPOSITORY  CTAN mirror to use (default: mirror.ctan.org)
#   TEXLIVE_FORCE_NEW   set to 1 to install into TEXLIVE_DIR even if a
#                       tlmgr is already on PATH
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
package_file="$root/_latex-template/texlive-packages.txt"
install_dir="${TEXLIVE_DIR:-$HOME/texlive}"
repository="${TEXLIVE_REPOSITORY:-https://mirror.ctan.org/systems/texlive/tlnet}"

mapfile -t packages < <(sed -e 's/#.*//' -e 's/[[:space:]]//g' "$package_file" | grep -v '^$')

# Is the tlmgr on PATH one we can install packages with? Distro-packaged
# TeX Live (e.g. Debian's /usr/bin/tlmgr) is managed by the system package
# manager and is too old anyway.
usable_tlmgr() {
  command -v tlmgr >/dev/null 2>&1 || return 1
  local texmfroot
  texmfroot="$(kpsewhich -var-value=TEXMFROOT 2>/dev/null)" || return 1
  [ -n "$texmfroot" ] && [ -w "$texmfroot" ] && [ -e "$texmfroot/tlpkg/texlive.tlpdb" ]
}

if [ "${TEXLIVE_FORCE_NEW:-0}" != "1" ] && usable_tlmgr; then
  echo "Using the existing TeX Live at $(kpsewhich -var-value=TEXMFROOT)"
else
  if [ -x "$install_dir"/bin/*/tlmgr ] 2>/dev/null; then
    echo "Using the existing TeX Live at $install_dir"
  else
    echo "Installing a minimal TeX Live into $install_dir"
    tmp="$(mktemp -d)"
    trap 'rm -rf "$tmp"' EXIT
    curl -fsSL "$repository/install-tl-unx.tar.gz" | tar -xz -C "$tmp" --strip-components=1
    cat > "$tmp/texlive.profile" <<PROFILE
selected_scheme scheme-infraonly
TEXDIR $install_dir
TEXMFLOCAL $install_dir/texmf-local
TEXMFSYSCONFIG $install_dir/texmf-config
TEXMFSYSVAR $install_dir/texmf-var
tlpdbopt_install_docfiles 0
tlpdbopt_install_srcfiles 0
PROFILE
    perl "$tmp/install-tl" --no-interaction --profile "$tmp/texlive.profile" --repository "$repository"
  fi
  bin_dir="$(dirname "$(ls "$install_dir"/bin/*/tlmgr | head -n 1)")"
  export PATH="$bin_dir:$PATH"
  path_hint="$bin_dir"
fi

tlmgr option repository "$repository"
tlmgr update --self
tlmgr install "${packages[@]}"

echo
echo "TeX Live is ready: $(lualatex --version | head -n 1)"
if [ -n "${path_hint:-}" ]; then
  echo "Add it to your PATH (e.g. in ~/.zshrc or ~/.bashrc) so MyST can find it:"
  echo "  export PATH=\"$path_hint:\$PATH\""
fi
