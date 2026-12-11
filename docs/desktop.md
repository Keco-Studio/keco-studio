# Keco Studio Desktop App

Download the Windows installer or the DMG matching your Mac from GitHub Releases.
Windows users can save the `.exe` to their Desktop. SmartScreen may warn because
the installer is unsigned. macOS builds are ad-hoc signed but not notarized, so
use Finder Open or Privacy & Security's Open Anyway control. Desktop sign-in is
email/password only; Google login remains in the browser. The app is online-only.
Validated external links open in the system application, and supported downloads
use the operating-system save dialog.

## Runtime compatibility

The web application reads trusted runtime identity from
`desktop.get_runtime_info`. Desktop protocol version `2` declares OAuth,
validated external links, and versioned file saving. Web CI checks the required
capabilities against `keco-desktop/main/desktop-protocol.json` before a web
change can merge. Older clients receive safe browser fallbacks and an update
notice; unsupported clients receive a required-update screen.

The update endpoint reads only published `Keco-Studio/keco-desktop` releases
and validates `desktop-release.json` before returning version metadata. It does
not return GitHub credentials or draft release details.
