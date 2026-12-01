import SwiftUI
import VisorKit

extension Project {
  var tint: Color? {
    let tone = ProjectGroups.tone(color)

    return tone == ProjectGroups.tone(nil) ? nil : Palette.named(tone)
  }

  var rowBackground: Color { tint.map { Palette.panel.mix(with: $0, by: 0.08) } ?? Palette.panel }
}

struct ProjectIcon: View {
  @Environment(AppModel.self) private var app
  let project: Project
  var size: CGFloat = 18
  @State private var favicon: UIImage?

  var body: some View {
    Group {
      if auto, let favicon {
        Image(uiImage: favicon).resizable().scaledToFit()
      } else {
        Image(systemName: symbol).font(.system(size: size * 0.85, weight: .medium))
      }
    }
    .frame(width: size, height: size)
    .foregroundStyle(Palette.named(ProjectGroups.tone(project.color)))
    .task(id: "\(project.icon ?? "auto") \(project.iconVersion ?? "")") { await load() }
    .accessibilityHidden(true)
  }

  private var auto: Bool { (project.icon ?? "auto") == "auto" }

  private var symbol: String {
    switch project.icon {
    case "code": "chevron.left.forwardslash.chevron.right"
    case "globe": "globe"
    case "terminal": "apple.terminal"
    case "book": "book"
    default: "folder"
    }
  }

  private func load() async {
    guard auto, let version = project.iconVersion, let client = app.client else {
      favicon = nil

      return
    }

    favicon = await ServerImages.load(
      VisorClient.path("/api/projects/icon", ["project": project.path, "v": version]), from: client)
  }
}
