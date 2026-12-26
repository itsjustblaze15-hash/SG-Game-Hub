# SG for Mac — installable website

Open https://itsjustblaze15-hash.github.io/SG-Game-Hub/mac/ in Safari and choose **File → Add to Dock**. In Chrome use **Install SG**.

Install SG first, then open games inside the installed app and choose **Download & play**. Wait until a game is **Ready offline** before disconnecting. All 46 library entries include their offline game files. SG downloads only games you select; the download manager can remove game files while keeping saves.

**Reload** checks the published Mac catalog and the existing SG-Game-Hub, Football-Universe-Simulator and Card-game repositories. It updates downloaded games, verifies file integrity, compresses new repository files locally, and retains the previous playable download if an update fails. A connection is needed for initial downloads and updates.

The Mac library uses the original SG Mac layout. ALIVE's browser edition uses an explicitly labeled local reactive simulation rather than a cloud AI service.

Offline assets are immutable, compressed, verified pieces on the `mac-offline-assets` branch. Game saves are scoped per game in browser storage and are excluded from this repository. The original iPhone website remains at the repository root.

COLOSSUS local multiplayer: one Mac runs the updated local SG app as host. Choose Create room to generate the room code and QR. iPhone, iPad and web players open mac/colossus-lan.html, then scan the host QR or open its local address. This uses a shared local Wi-Fi/hotspot without internet; it is not remote internet matchmaking.
