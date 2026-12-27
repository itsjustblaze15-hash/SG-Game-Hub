# SG for Mac — installable website

Open https://itsjustblaze15-hash.github.io/SG-Game-Hub/mac/ in Safari and choose **File → Add to Dock**. In Chrome use **Install SG**.

Install SG first, then open games inside the installed app and choose **Download & play**. Wait until a game is **Ready offline** before disconnecting. All 46 library entries include their offline game files. SG downloads only games you select; the download manager can remove game files while keeping saves.

**Reload** checks the published Mac catalog and the existing SG-Game-Hub, Football-Universe-Simulator and Card-game repositories. It updates downloaded games, verifies file integrity, compresses new repository files locally, and retains the previous playable download if an update fails. A connection is needed for initial downloads and updates.

The Mac library uses the original SG Mac layout. ALIVE's browser edition uses an explicitly labeled local reactive simulation rather than a cloud AI service.

Offline assets are immutable, compressed, verified pieces on the `mac-offline-assets` branch. Game saves are scoped per game in browser storage and are excluded from this repository. The original iPhone website remains at the repository root.

COLOSSUS multiplayer stays inside SG. Host here creates a direct local-network room; each guest scans an invitation QR in SG and returns a reply QR for the host to scan. Pairing does not use an internet server or external Safari page. Camera scanning is optional; pairing codes can be copied and pasted instead. Devices must be able to reach each other on the same local network.
