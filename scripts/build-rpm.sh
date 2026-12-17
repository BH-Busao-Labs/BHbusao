#!/usr/bin/env bash
# Builds BH Busão RPM packages directly from electron-builder's unpacked dirs
# using a minimal, deterministic spec (no fpm). Produces x86_64 and aarch64 RPMs.
# Usage: scripts/build-rpm.sh <appDir> <version> <outDir> <iconDir> <maintainer> <homepage>
set -euo pipefail

APPDIR="$(cd "${1:?appDir}" && pwd)"
VERSION="${2:?version}"
OUTDIR="$(mkdir -p "${3:?outDir}" && cd "${3:?outDir}" && pwd)"
ICONDIR="$(cd "${4:?iconDir}" && pwd)"
MAINTAINER="${5:?maintainer}"
HOMEPAGE="${6:?homepage}"
NAME="bh-busao-desktop"
TOP="$(mktemp -d)"
trap 'rm -rf "$TOP"' EXIT
mkdir -p "$TOP"/{BUILD,RPMS,SOURCES,SPECS,SRPMS} "$OUTDIR"

build_arch() {
  local arch="$1" target="$2" unpacked="$3"
  cat > "$TOP/SPECS/$NAME.spec" <<SPEC
Name: $NAME
Version: $VERSION
Release: 1
Summary: BH Busão desktop
License: MIT
URL: $HOMEPAGE
Vendor: BH-Busao-Labs
Packager: $MAINTAINER
AutoReqProv: no
BuildArch: $arch

%description
Aplicativo desktop do BH Busão (transporte público de Belo Horizonte/MG).

%install
rm -rf %{buildroot}
mkdir -p "%{buildroot}/opt/BH Busão" "%{buildroot}/usr/share/applications" "%{buildroot}/usr/share/icons/hicolor"
cp -a "$unpacked/." "%{buildroot}/opt/BH Busão/"
cat > "%{buildroot}/usr/share/applications/$NAME.desktop" <<DESKTOP
[Desktop Entry]
Name=BH Busão
Comment=Transporte público de Belo Horizonte
Exec="/opt/BH Busão/bh-busao" %U
Icon=bh-busao
Terminal=false
Type=Application
Categories=Utility;
DESKTOP
for s in 16 32 48 64 128 256 512; do
  if [ -f "$ICONDIR/\${s}x\${s}.png" ]; then
    install -Dm644 "$ICONDIR/\${s}x\${s}.png" "%{buildroot}/usr/share/icons/hicolor/\${s}x\${s}/apps/bh-busao.png"
  fi
done

%files
/opt/BH Busão
/usr/share/applications/$NAME.desktop
/usr/share/icons/hicolor/*/apps/bh-busao.png
SPEC
  if ! rpmbuild -bb --target "$target" \
    --define "_topdir $TOP" \
    --define "_tmppath /tmp" \
    "$TOP/SPECS/$NAME.spec" > "$TOP/rpmbuild.log" 2>&1; then
    cat "$TOP/rpmbuild.log" >&2
    exit 1
  fi
  if [ "${RPM_VERBOSE:-0}" = "1" ]; then cat "$TOP/rpmbuild.log"; fi
}

extract_from_appimage() {
  local appimage="$1" dest="$2"
  [ -f "$appimage" ] || { echo "AppImage de origem ausente: $appimage" >&2; return 1; }
  local abs; abs="$(cd "$(dirname "$appimage")" && pwd)/$(basename "$appimage")"
  local tmp; tmp="$(mktemp -d)"
  ( cd "$tmp" && "$abs" --appimage-extract >/dev/null 2>&1 )
  [ -d "$tmp/squashfs-root" ] || { rm -rf "$tmp"; return 1; }
  mkdir -p "$dest"
  cp -a "$tmp/squashfs-root/." "$dest/"
  rm -rf "$tmp"
}

build_one() {
  local arch="$1" target="$2" unpacked="$3" appimage="$4"
  echo "== RPM $arch ($target)"
  if [ ! -d "$unpacked" ]; then
    echo "unpacked dir missing ($unpacked); extracting from AppImage $appimage" >&2
    extract_from_appimage "$appimage" "$unpacked"
  fi
  [ -d "$unpacked" ] || { echo "missing app dir for $arch" >&2; exit 1; }
  build_arch "$arch" "$target" "$unpacked"
  local built
  built=$(find "$TOP/RPMS" -name "*.rpm" | head -1)
  [ -n "$built" ] || { echo "rpmbuild produced no file for $arch" >&2; exit 1; }
  mv "$built" "$OUTDIR/BH-Busao-$VERSION-$arch.rpm"
  rm -rf "$TOP/BUILD" "$TOP/RPMS"
}

build_one x86_64 x86_64-unknown-linux "$APPDIR/linux-unpacked" "$APPDIR/BH-Busao-$VERSION-x86_64.AppImage"
build_one aarch64 aarch64-unknown-linux "$APPDIR/linux-arm64-unpacked" "$APPDIR/BH-Busao-$VERSION-arm64.AppImage"
ls -la "$OUTDIR"/*.rpm
