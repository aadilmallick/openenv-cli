#!/bin/sh

# Installs {{name}} from GitHub releases. Detects OS/CPU, verifies SHA-256, installs to a user dir.
# Usage: curl -fsSL https://raw.githubusercontent.com/{{repo}}/main/install.sh | sh
#   {{NAME}}_VERSION=0.1.0   pin a release
#   INSTALL_DIR=~/.local/bin change the destination

set -eu

REPOSITORY="${CLI_REPOSITORY:-{{repo}}}"
VERSION="${{{NAME}}_VERSION:-latest}"
INSTALL_DIR="${INSTALL_DIR:-${HOME}/.local/bin}"

case "$(uname -s)" in
  Darwin)
    release_os="macos"
    ;;
  Linux)
    release_os="linux"
    ;;
  *)
    echo "{{name}}'s installer supports macOS and Linux only; use a Windows release asset on Windows." >&2
    exit 1
    ;;
esac

case "$(uname -m)" in
  x86_64|amd64)
    release_arch="x86_64"
    ;;
  arm64|aarch64)
    release_arch="aarch64"
    ;;
  *)
    echo "Unsupported CPU architecture: $(uname -m)" >&2
    exit 1
    ;;
esac

asset="{{name}}-${release_os}-${release_arch}"
if [ "$VERSION" = "latest" ]; then
  release_base="https://github.com/${REPOSITORY}/releases/latest/download"
else
  VERSION=${VERSION#v}
  release_base="https://github.com/${REPOSITORY}/releases/download/v${VERSION}"
fi

if ! command -v curl >/dev/null 2>&1; then
  echo "curl is required to install {{name}}." >&2
  exit 1
fi

if command -v sha256sum >/dev/null 2>&1; then
  checksum_command="sha256sum"
elif command -v shasum >/dev/null 2>&1; then
  checksum_command="shasum"
else
  echo "A SHA-256 utility (sha256sum or shasum) is required to verify {{name}}." >&2
  exit 1
fi

temporary_directory=$(mktemp -d 2>/dev/null || mktemp -d -t {{name}}-install)
cleanup() {
  rm -rf "$temporary_directory"
}
trap cleanup 0 INT TERM

binary_path="${temporary_directory}/${asset}"
checksums_path="${temporary_directory}/SHA256SUMS"

echo "Downloading {{name}} for ${release_os}/${release_arch}..."
curl --fail --location --silent --show-error \
  "${release_base}/${asset}" \
  --output "$binary_path"
curl --fail --location --silent --show-error \
  "${release_base}/SHA256SUMS" \
  --output "$checksums_path"

expected_checksum=$(awk -v asset="$asset" '$2 == asset { print $1; exit }' "$checksums_path")
if [ -z "$expected_checksum" ]; then
  echo "No checksum found for ${asset}." >&2
  exit 1
fi

if [ "$checksum_command" = "sha256sum" ]; then
  actual_checksum=$(sha256sum "$binary_path" | awk '{print $1}')
else
  actual_checksum=$(shasum -a 256 "$binary_path" | awk '{print $1}')
fi

if [ "$actual_checksum" != "$expected_checksum" ]; then
  echo "Checksum verification failed for ${asset}." >&2
  exit 1
fi

mkdir -p "$INSTALL_DIR"
chmod 0755 "$binary_path"
mv "$binary_path" "${INSTALL_DIR}/{{name}}"

echo "Installed {{name}} to ${INSTALL_DIR}/{{name}}"
case ":${PATH}:" in
  *":${INSTALL_DIR}:"*) ;;
  *) echo "Add ${INSTALL_DIR} to PATH if it is not already there." ;;
esac
