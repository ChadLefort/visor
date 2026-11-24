import SwiftUI
import VisorKit

/// The mark of the program in front of a Rex terminal: an agent's own, as Visor starts them, or a
/// standard one for the shell and the owner's usual tools.
struct RexProgramMark: View {
  let program: String?
  var size: CGFloat = 16

  var body: some View {
    if let agent = TerminalAgents.shared.installed.first(where: {
      ($0.command as NSString).lastPathComponent == program
    }) {
      AgentMark(agent: agent, size: size)
    } else if let brand {
      Image(brand).resizable().scaledToFit().frame(width: size, height: size)
    } else {
      Image(systemName: symbol)
        .font(.system(size: size * 0.8, weight: .medium))
        .foregroundStyle(Palette.muted)
        .frame(width: size, height: size)
    }
  }

  /// A tool with a file-type icon of its own, as the file tree draws them.
  private var brand: String? {
    switch program {
    case "bun", "bunx": "FileType-bun"
    case "node", "npm", "npx", "pnpm", "yarn": "FileType-npm"
    case "docker", "lazydocker": "FileType-docker"
    case "python", "python3", "uv", "ipython": "FileType-python"
    case "cargo", "rustc": "FileType-rust"
    case "go": "FileType-go"
    default: nil
    }
  }

  private var symbol: String {
    switch program {
    case "nvim", "vim", "vi", "hx", "helix": "chevron.left.forwardslash.chevron.right"
    case "yazi": "folder"
    case "lazygit", "git", "tig": "arrow.triangle.branch"
    case "visor": "eye"
    case "ssh", "mosh", "et": "network"
    case "htop", "btop", "top": "gauge.with.dots.needle.33percent"
    case "less", "tail", "man", "bat": "doc.text"
    default: "apple.terminal"
    }
  }
}
